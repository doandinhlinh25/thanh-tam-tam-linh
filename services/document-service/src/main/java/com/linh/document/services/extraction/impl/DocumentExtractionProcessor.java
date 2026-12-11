package com.linh.document.services.extraction.impl;

import com.linh.document.constants.DocumentContract;
import com.linh.document.entity.Documents;
import com.linh.document.repository.DocumentsRepository;
import com.linh.document.repository.ExtractedPagesRepository;
import com.linh.document.services.extraction.ExtractedPage;
import com.linh.document.services.extraction.IPdfTextExtractor;
import com.linh.document.services.extraction.PdfExtractionException;
import com.linh.document.services.storage.IDocumentObjectStore;
import com.linh.document.utils.IngestionJobIds;
import java.util.List;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Xử lý một sự kiện ingestion theo phiên bản, không tạo chunk trong D03. */
@Service
public class DocumentExtractionProcessor {
    private final DocumentsRepository repository;
    private final IDocumentObjectStore objectStore;
    private final IPdfTextExtractor extractor;
    private final ExtractedPagesRepository pagesRepository;

    /**
     * @param repository kho trạng thái Document
     * @param objectStore kho PDF riêng tư
     * @param extractor bộ đọc văn bản theo trang
     * @param pagesRepository kho văn bản theo trang
     */
    public DocumentExtractionProcessor(DocumentsRepository repository, IDocumentObjectStore objectStore,
            IPdfTextExtractor extractor, ExtractedPagesRepository pagesRepository) {
        this.repository = repository;
        this.objectStore = objectStore;
        this.extractor = extractor;
        this.pagesRepository = pagesRepository;
    }

    /**
     * Nhận đúng tài liệu còn QUEUED; chỉ xác nhận thông điệp lặp khi kết quả bền vững đã kiểm chứng.
     * Lỗi hạ tầng rollback claim để message được giao lại. Lỗi PDF được commit
     * thành FAILED trước khi consumer ACK.
     *
     * @param documentId mã tài liệu từ sự kiện
     * @param tenantId tenant từ sự kiện, phải khớp bản ghi Document
     * @param version phiên bản từ sự kiện
     * @return văn bản và số trang gốc, hoặc rỗng nếu kết quả trước đó đã được xác nhận
     */
    @Transactional(noRollbackFor = PdfExtractionException.class)
    public List<ExtractedPage> process(String documentId, String tenantId, int version) {
        int claimed = repository.claimExtraction(DocumentContract.PROCESSING, documentId, tenantId,
                version, DocumentContract.QUEUED);
        if (claimed == 0) {
            if (confirmedPriorOutcome(documentId, tenantId, version)) {
                return List.of();
            }
            throw new IllegalStateException("Previous extraction outcome is not confirmed");
        }
        Documents document = repository.findByDocumentIdAndTenantId(documentId, tenantId).orElseThrow();
        try {
            List<ExtractedPage> pages = extractor.extract(objectStore.get(document.storageKey()));
            pagesRepository.replace(tenantId, documentId, version, pages);
            if (repository.completeExtraction(pages.size(), documentId, tenantId, version,
                    DocumentContract.PROCESSING) != 1 || repository.updateJobStatus(DocumentContract.PROCESSING,
                    documentId, tenantId, version) != 1) {
                throw new IllegalStateException("Extraction state changed during processing");
            }
            return pages;
        } catch (PdfExtractionException error) {
            if (repository.failExtraction(DocumentContract.FAILED, error.errorCode(), documentId, tenantId,
                    version, DocumentContract.PROCESSING) != 1 || repository.updateJobStatus(
                    DocumentContract.FAILED, documentId, tenantId, version) != 1) {
                throw new IllegalStateException("Extraction failure state could not be saved");
            }
            throw error;
        }
    }

    private boolean confirmedPriorOutcome(String documentId, String tenantId, int version) {
        Documents current = repository.findByDocumentIdAndTenantId(documentId, tenantId)
                .orElseThrow(() -> new IllegalStateException("Document identity mismatch"));
        if (current.documentVersion() != version) {
            return false;
        }
        String jobStatus = repository.findJobStatus(IngestionJobIds.forDocument(documentId, version),
                tenantId, documentId, version)
                .orElseThrow(() -> new IllegalStateException("Ingestion job identity mismatch"));
        if (DocumentContract.FAILED.equals(current.status())) {
            return current.failureCode() != null && DocumentContract.FAILED.equals(jobStatus);
        }
        return DocumentContract.PROCESSING.equals(current.status())
                && DocumentContract.PROCESSING.equals(jobStatus)
                && current.pageCount() != null && current.pageCount() > 0
                && pagesRepository.count(tenantId, documentId, version) == current.pageCount();
    }

    /**
     * Kiểm tra failure đã commit nhưng còn phải chuyển message sang DLQ trước khi ACK.
     *
     * @param documentId mã tài liệu
     * @param tenantId tenant sở hữu
     * @param version phiên bản tài liệu
     * @return true nếu đúng job đã hết lượt retry và ghi lỗi bền vững
     */
    @Transactional(readOnly = true)
    public boolean isRetryExhausted(String documentId, String tenantId, int version) {
        Documents current = repository.findByDocumentIdAndTenantId(documentId, tenantId)
                .orElseThrow(() -> new IllegalStateException("Document identity mismatch"));
        if (current.documentVersion() != version) {
            throw new IllegalStateException("Document version mismatch");
        }
        String jobStatus = repository.findJobStatus(IngestionJobIds.forDocument(documentId, version),
                tenantId, documentId, version)
                .orElseThrow(() -> new IllegalStateException("Ingestion job identity mismatch"));
        return DocumentContract.FAILED.equals(current.status())
                && DocumentContract.RETRY_EXHAUSTED.equals(current.failureCode())
                && DocumentContract.FAILED.equals(jobStatus);
    }

    /**
     * Ghi lỗi hạ tầng sau khi đã hết lượt retry; gọi lại an toàn khi document đã đóng.
     * @param documentId mã tài liệu
     * @param tenantId tenant sở hữu
     * @param version phiên bản
     */
    @Transactional
    public void failAfterRetries(String documentId, String tenantId, int version) {
        String jobId = IngestionJobIds.forDocument(documentId, version);
        int updated = repository.failQueued(DocumentContract.FAILED, DocumentContract.RETRY_EXHAUSTED,
                documentId, tenantId, version, DocumentContract.QUEUED);
        if (updated == 1) {
            repository.findJobStatus(jobId, tenantId, documentId, version)
                    .orElseThrow(() -> new IllegalStateException("Ingestion job identity mismatch"));
            if (repository.updateJobStatus(DocumentContract.FAILED, documentId, tenantId, version) != 1) {
                throw new IllegalStateException("Ingestion job failure could not be saved");
            }
            return;
        }
        if (updated != 0) {
            throw new IllegalStateException("Unexpected document failure update count");
        }
        Documents current = repository.findByDocumentIdAndTenantId(documentId, tenantId)
                .orElseThrow(() -> new IllegalStateException("Document identity mismatch"));
        if (current.documentVersion() != version) {
            throw new IllegalStateException("Document version mismatch");
        }
        String jobStatus = repository.findJobStatus(jobId, tenantId, documentId, version)
                .orElseThrow(() -> new IllegalStateException("Ingestion job identity mismatch"));
        if (!DocumentContract.FAILED.equals(current.status())
                || !DocumentContract.RETRY_EXHAUSTED.equals(current.failureCode())
                || !DocumentContract.FAILED.equals(jobStatus)) {
            throw new IllegalStateException("Document failure state is not confirmed");
        }
    }
}
