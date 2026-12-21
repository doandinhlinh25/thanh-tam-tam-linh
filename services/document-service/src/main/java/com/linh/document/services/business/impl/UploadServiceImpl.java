package com.linh.document.services.business.impl;

import com.linh.document.constants.DocumentContract;
import com.linh.document.exception.DocumentException;
import com.linh.document.exception.RegistrationOutcomeUnknownException;
import com.linh.document.entity.Documents;
import com.linh.document.repository.DocumentsRepository;
import com.linh.document.services.business.IUploadService;
import com.linh.document.services.authorization.AuthorizedUploader;
import com.linh.document.services.storage.IDocumentObjectStore;
import com.linh.document.services.queue.impl.IngestionIntentPublisher;
import jakarta.validation.ConstraintViolation;
import jakarta.validation.ConstraintViolationException;
import jakarta.validation.Validator;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.Set;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

/** Điều phối một lượt tải PDF đã được cấp quyền qua các bước lưu tệp, lưu siêu dữ liệu và xử lý dữ liệu. */
@Service
public class UploadServiceImpl implements IUploadService {
    private static final String HASH_ALGORITHM = "SHA-256";
    private static final String STORAGE_SEPARATOR = "/";
    private static final String KEY_CONFLICT_CODE = "DOCUMENT_IDEMPOTENCY_CONFLICT";
    private static final String KEY_CONFLICT_MESSAGE = "Khóa upload đã được dùng cho nội dung khác";
    private static final String MISSING_CONCURRENT_MESSAGE = "Không tìm thấy tài liệu sau xung đột khóa upload";
    private static final String QUEUE_ERROR_CODE = "DOCUMENT_QUEUE_UNAVAILABLE";
    private static final String QUEUE_ERROR_MESSAGE = "Không thể xác nhận yêu cầu xử lý tài liệu";
    private final DocumentsRepository repository;
    private final IDocumentObjectStore objectStore;
    private final IngestionIntentPublisher publisher;
    private final Validator validator;
    private com.linh.document.services.storage.StorageQuotaService storageQuota;
    @org.springframework.beans.factory.annotation.Autowired
    public void setStorageQuota(com.linh.document.services.storage.StorageQuotaService storageQuota) { this.storageQuota = storageQuota; }
    private final long publicationLeaseMillis;

    /**
     * Kết nối quy trình tải lên với các bộ kết nối hạ tầng.
     *
     * @param repository kho tài liệu MongoDB
     * @param objectStore kho lưu trữ tệp PDF
     * @param publisher publisher yêu cầu xử lý đã đăng ký bền vững
     * @param validator bộ kiểm tra ràng buộc dữ liệu của thực thể
     * @param publicationLeaseMillis thời hạn claim publisher
     */
    public UploadServiceImpl(DocumentsRepository repository, IDocumentObjectStore objectStore,
            IngestionIntentPublisher publisher, Validator validator,
            @org.springframework.beans.factory.annotation.Value("${document.publication.lease-ms:60000}") long publicationLeaseMillis) {
        this.repository = repository;
        this.objectStore = objectStore;
        this.publisher = publisher;
        this.validator = validator;
        if (publicationLeaseMillis <= 0) throw new IllegalArgumentException("Invalid publication lease");
        this.publicationLeaseMillis = publicationLeaseMillis;
    }

    /**
     * Lưu tệp PDF đã kiểm tra và yêu cầu xử lý dữ liệu trước khi trả về thành công.
     *
     * @param courseId mã khóa học
     * @param idempotencyKey khóa chống trùng của lượt tải lên
     * @param fileName tên tệp gốc
     * @param bytes dữ liệu tệp PDF được tải lên
     * @param uploader tenant và người tải lên đã được xác minh
     * @return siêu dữ liệu tài liệu đã lưu
     */
    @Override
    public Documents upload(String courseId, String idempotencyKey, String fileName,
            byte[] bytes, AuthorizedUploader uploader) {
        String checksum = checksum(bytes);
        Documents existing = repository.findByTenantIdAndCourseIdAndUploaderUserIdAndIdempotencyKey(
                uploader.tenantId(), courseId, uploader.userId(), idempotencyKey).orElse(null);
        if (existing != null) {
            return reuseExisting(existing, checksum);
        }
        String documentId = UUID.randomUUID().toString();
        String storageKey = String.join(STORAGE_SEPARATOR, uploader.tenantId(), courseId, documentId,
                DocumentContract.INITIAL_DOCUMENT_VERSION + DocumentContract.PDF_EXTENSION);
        String safeFileName = fileName.replace('\\', '/');
        safeFileName = safeFileName.substring(safeFileName.lastIndexOf(STORAGE_SEPARATOR) + STORAGE_SEPARATOR.length());
        Documents document = new Documents(documentId, uploader.tenantId(), courseId, uploader.userId(),
                idempotencyKey, safeFileName, bytes.length, checksum, storageKey, DocumentContract.COURSE_SCOPE,
                DocumentContract.UPLOADED, DocumentContract.INITIAL_DOCUMENT_VERSION, null, null, null, null);
        Set<ConstraintViolation<Documents>> violations = validator.validate(document);
        if (!violations.isEmpty()) {
            throw new ConstraintViolationException(violations);
        }
        if (storageQuota != null) storageQuota.reserve(uploader.tenantId(), "course", documentId, bytes.length);
        try { objectStore.put(storageKey, bytes); }
        catch (RuntimeException error) {
            if (storageQuota != null && storageQuota.enabled()) {
                try { removeAndRelease(document); } catch (RuntimeException cleanupError) { error.addSuppressed(cleanupError); }
            }
            throw error;
        }
        Documents created;
        try {
            created = repository.createIfAbsent(document);
        } catch (RuntimeException error) {
            // An ambiguous registration retains its object and quota reservation for retry/reconciliation.
            if (error instanceof RegistrationOutcomeUnknownException) throw error;
            // Preserve conservative accounting for other failures while quota enforcement is enabled.
            if (storageQuota == null || !storageQuota.enabled()) {
                try { objectStore.remove(storageKey); }
                catch (RuntimeException cleanupError) { error.addSuppressed(cleanupError); }
            }
            throw error;
        }
        if (created == null) {
            removeAndRelease(document);
            Documents concurrent = repository.findByTenantIdAndCourseIdAndUploaderUserIdAndIdempotencyKey(
                    uploader.tenantId(), courseId, uploader.userId(), idempotencyKey).orElse(null);
            if (concurrent == null) {
                throw new IllegalStateException(MISSING_CONCURRENT_MESSAGE);
            }
            return reuseExisting(concurrent, checksum);
        }
        if (storageQuota != null) storageQuota.commit(uploader.tenantId(), "course", documentId);
        return enqueueIfRequired(created);
    }

    private Documents reuseExisting(Documents record, String checksum) {
        if ("DELETING".equals(record.status()) || "DELETED".equals(record.status())
                || !hasSameContent(record, checksum)) {
            throw new DocumentException(HttpStatus.CONFLICT, KEY_CONFLICT_CODE, KEY_CONFLICT_MESSAGE);
        }
        if (storageQuota != null) storageQuota.commit(record.tenantId(), "course", record.documentId());
        return enqueueIfRequired(record);
    }

    private void removeAndRelease(Documents document) {
        objectStore.remove(document.storageKey());
        if (storageQuota != null) storageQuota.release(document.tenantId(), "course", document.documentId());
    }

    private Documents enqueueIfRequired(Documents record) {
        if (!DocumentContract.UPLOADED.equals(record.status())) {
            return record;
        }
        if (!publisher.publish(record, publicationLeaseMillis)) {
            throw new DocumentException(HttpStatus.SERVICE_UNAVAILABLE, QUEUE_ERROR_CODE, QUEUE_ERROR_MESSAGE);
        }
        return repository.markQueued(record);
    }

    private boolean hasSameContent(Documents record, String checksum) {
        return record.checksumSha256().equals(checksum);
    }

    private String checksum(byte[] bytes) {
        try {
            MessageDigest digest = MessageDigest.getInstance(HASH_ALGORITHM);
            return HexFormat.of().formatHex(digest.digest(bytes));
        } catch (NoSuchAlgorithmException error) {
            throw new IllegalStateException(error);
        }
    }
}
