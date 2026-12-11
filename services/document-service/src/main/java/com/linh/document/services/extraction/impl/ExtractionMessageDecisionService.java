package com.linh.document.services.extraction.impl;

import com.linh.document.constants.DocumentContract;
import com.linh.document.repository.DocumentsRepository;
import com.linh.document.repository.ExtractionMessageAuditRepository;
import com.linh.document.repository.ExtractionMessageAuditRepository.AuditEntry;
import com.linh.document.utils.IngestionJobIds;
import java.util.Objects;
import java.util.Optional;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Phân loại message từ metadata PostgreSQL trước khi đọc PDF riêng tư. */
@Service
public class ExtractionMessageDecisionService {
    private static final String LOCK_DOCUMENT = """
            SELECT tenant_id, document_version, status FROM documents
            WHERE document_id = ? FOR UPDATE
            """;
    private final JdbcTemplate jdbc;
    private final DocumentsRepository documents;
    private final ExtractionMessageAuditRepository audit;

    /**
     * @param jdbc kết nối PostgreSQL cùng transaction Document
     * @param documents kho Document và ingestion job
     * @param audit kho bằng chứng terminal
     */
    public ExtractionMessageDecisionService(JdbcTemplate jdbc, DocumentsRepository documents,
            ExtractionMessageAuditRepository audit) {
        this.jdbc = jdbc;
        this.documents = documents;
        this.audit = audit;
    }

    /**
     * Quyết định cho một message; job SKIPPED và audit được ghi trong cùng transaction.
     *
     * @param sourceStream source stream
     * @param consumerGroup consumer group
     * @param streamMessageId ID của message
     * @param tenantId tenant trong event
     * @param documentId document trong event
     * @param version version trong event
     * @param jobId job trong event
     * @param correlationId correlation ID tùy chọn
     * @return hành động cần thực hiện sau khi transaction hoàn tất
     */
    @Transactional
    public Decision classify(String sourceStream, String consumerGroup, String streamMessageId,
            String tenantId, String documentId, int version, String jobId, String correlationId) {
        Optional<AuditEntry> previous = audit.find(sourceStream, consumerGroup, streamMessageId);
        if (previous.isPresent()) {
            AuditEntry saved = previous.get();
            if (!Objects.equals(saved.tenantId(), tenantId)
                    || !Objects.equals(saved.documentId(), documentId)
                    || !Objects.equals(saved.jobId(), jobId)
                    || !Objects.equals(saved.messageDocumentVersion(), version)) {
                throw new IllegalStateException("Audit identity mismatch");
            }
            if (DocumentContract.AUDIT_DECISION_SKIP_ACK.equals(saved.decision())) {
                return Decision.SKIP_ACK;
            }
            if (DocumentContract.AUDIT_DECISION_QUARANTINE.equals(saved.decision())) {
                return Decision.TENANT_MISMATCH;
            }
            throw new IllegalStateException("Unsupported terminal audit decision");
        }
        if (!IngestionJobIds.forDocument(documentId, version).equals(jobId)) {
            return Decision.RETRY;
        }
        Optional<DocumentSnapshot> snapshot = jdbc.query(LOCK_DOCUMENT, (result, row) ->
                new DocumentSnapshot(result.getString("tenant_id"),
                        result.getInt("document_version"), result.getString("status")),
                documentId).stream().findFirst();
        if (snapshot.isEmpty()) {
            return Decision.RETRY;
        }
        DocumentSnapshot current = snapshot.get();
        if (!current.tenantId().equals(tenantId)) {
            audit.record(new AuditEntry(sourceStream, consumerGroup, streamMessageId, tenantId,
                    documentId, jobId, version, null, DocumentContract.TENANT_MISMATCH,
                    DocumentContract.AUDIT_DECISION_QUARANTINE, correlationId, null));
            return Decision.TENANT_MISMATCH;
        }
        if (DocumentContract.DELETED.equals(current.status())) {
            return skipAndAudit(sourceStream, consumerGroup, streamMessageId, tenantId,
                    documentId, version, jobId, current.version(),
                    DocumentContract.DOCUMENT_DELETED, correlationId);
        }
        if (version < current.version()) {
            return skipAndAudit(sourceStream, consumerGroup, streamMessageId, tenantId,
                    documentId, version, jobId, current.version(),
                    DocumentContract.STALE_DOCUMENT_VERSION, correlationId);
        }
        if (version > current.version() || DocumentContract.DELETING.equals(current.status())) {
            return Decision.RETRY;
        }
        return Decision.PROCESS;
    }

    private Decision skipAndAudit(String sourceStream, String consumerGroup, String streamMessageId,
            String tenantId, String documentId, int version, String jobId, int currentVersion,
            String reasonCode, String correlationId) {
        int changed = documents.skipJob(DocumentContract.SKIPPED, jobId, tenantId, documentId,
                version, DocumentContract.QUEUED, DocumentContract.PROCESSING);
        if (changed != 1) {
            String status = documents.findJobStatus(jobId, tenantId, documentId, version)
                    .orElseThrow(() -> new IllegalStateException("Ingestion job identity mismatch"));
            if (!DocumentContract.SKIPPED.equals(status) && !DocumentContract.FAILED.equals(status)) {
                throw new IllegalStateException("Ingestion job cannot be skipped");
            }
        }
        audit.record(new AuditEntry(sourceStream, consumerGroup, streamMessageId, tenantId,
                documentId, jobId, version, currentVersion, reasonCode,
                DocumentContract.AUDIT_DECISION_SKIP_ACK, correlationId, null));
        return Decision.SKIP_ACK;
    }

    private record DocumentSnapshot(String tenantId, int version, String status) {
    }

    /** Các hành động nội bộ của worker trước khi ACK một message. */
    public enum Decision {
        PROCESS,
        SKIP_ACK,
        RETRY,
        TENANT_MISMATCH
    }
}
