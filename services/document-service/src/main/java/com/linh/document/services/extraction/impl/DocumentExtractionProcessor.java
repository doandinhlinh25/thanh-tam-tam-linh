package com.linh.document.services.extraction.impl;

import com.linh.document.repository.DocumentsRepository;
import com.linh.document.services.extraction.IPdfTextExtractor;
import com.linh.document.services.storage.IDocumentObjectStore;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import org.bson.Document;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

/** Xử lý PDF sau reservation đã được cấp, không thực hiện ACK. */
@Service
public class DocumentExtractionProcessor {
    private final DocumentsRepository documents;
    private final ExtractionReservationService reservations;
    private final IDocumentObjectStore storage;
    private final IPdfTextExtractor extractor;
    private final ExtractionCommitService commits;
    private final long maxBytes;

    /**
     * @param documents metadata repository
     * @param reservations ownership guard
     * @param storage object storage
     * @param extractor PDF extractor
     * @param commits transactional page writer
     * @param maxBytes giới hạn PDF
     */
    public DocumentExtractionProcessor(DocumentsRepository documents, ExtractionReservationService reservations,
            IDocumentObjectStore storage, IPdfTextExtractor extractor, ExtractionCommitService commits,
            @Value("${MAX_UPLOAD_BYTES}") long maxBytes) {
        this.documents = documents;
        this.reservations = reservations;
        this.storage = storage;
        this.extractor = extractor;
        this.commits = commits;
        this.maxBytes = maxBytes;
    }

    /**
     * Đọc PDF và commit pages khi quyền sở hữu hiện hành đã xác minh.
     * @param attempt reservation do worker trả về
     * @return true nếu commit đã hoàn tất
     */
    public boolean process(Document attempt) {
        String tenant = attempt.getString("tenantId");
        String documentId = attempt.getString("documentId");
        String jobId = attempt.getString("_id");
        String owner = attempt.getString("ownerId");
        String token = attempt.getString("reservationId");
        int version = attempt.getInteger("documentVersion");
        long fence = ((Number) attempt.get("fencingToken")).longValue();
        if (reservations.reconcile(tenant, documentId, version, jobId, owner, token)
                != ExtractionReservationService.ReservationResolution.CURRENT) return false;
        var document = documents.findByDocumentIdAndTenantId(documentId, tenant).orElseThrow();
        if (document.documentVersion() != version || !"PROCESSING".equals(document.status())) return false;
        byte[] content = storage.get(document.storageKey(), document.byteSize(), maxBytes);
        try {
            String checksum = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(content));
            if (!checksum.equalsIgnoreCase(document.checksumSha256())) throw new IllegalStateException("Stored PDF checksum mismatch");
        } catch (NoSuchAlgorithmException error) { throw new IllegalStateException(error); }
        var pages = extractor.extract(content);
        commits.commitSourceBound(tenant, documentId, version, jobId, token, owner, fence, pages);
        return true;
    }
}
