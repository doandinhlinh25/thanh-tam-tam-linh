package com.linh.document.repository;

import java.time.Instant;
import java.util.Objects;
import java.util.Optional;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

/** Lưu quyết định terminal của message extraction trong PostgreSQL. */
@Repository
public class ExtractionMessageAuditRepository {
    private static final String INSERT_AUDIT = """
            INSERT INTO extraction_message_audit (source_stream, consumer_group, stream_message_id,
                tenant_id, document_id, job_id, message_document_version, current_document_version,
                reason_code, decision, correlation_id)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT (source_stream, consumer_group, stream_message_id) DO NOTHING
            """;
    private static final String SELECT_AUDIT = """
            SELECT source_stream, consumer_group, stream_message_id, tenant_id, document_id,
                job_id, message_document_version, current_document_version, reason_code,
                decision, correlation_id, created_at
            FROM extraction_message_audit
            WHERE source_stream = ? AND consumer_group = ? AND stream_message_id = ?
            """;
    private final JdbcTemplate jdbc;

    /** @param jdbc kết nối PostgreSQL cùng transaction với document/job */
    public ExtractionMessageAuditRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /**
     * Ghi một quyết định terminal; giao lại cùng message không được đổi quyết định.
     *
     * @param entry bằng chứng audit tối thiểu
     * @return bản ghi đã commit hoặc đã tồn tại trong transaction hiện tại
     */
    public AuditEntry record(AuditEntry entry) {
        jdbc.update(INSERT_AUDIT, entry.sourceStream(), entry.consumerGroup(), entry.streamMessageId(),
                entry.tenantId(), entry.documentId(), entry.jobId(), entry.messageDocumentVersion(),
                entry.currentDocumentVersion(), entry.reasonCode(), entry.decision(), entry.correlationId());
        AuditEntry saved = find(entry.sourceStream(), entry.consumerGroup(), entry.streamMessageId())
                .orElseThrow(() -> new IllegalStateException("Extraction audit could not be verified"));
        if (!Objects.equals(saved.tenantId(), entry.tenantId())
                || !Objects.equals(saved.documentId(), entry.documentId())
                || !Objects.equals(saved.jobId(), entry.jobId())
                || !Objects.equals(saved.messageDocumentVersion(), entry.messageDocumentVersion())
                || !Objects.equals(saved.reasonCode(), entry.reasonCode())
                || !Objects.equals(saved.decision(), entry.decision())) {
            throw new IllegalStateException("Extraction audit decision conflict");
        }
        return saved;
    }

    /**
     * Tìm bằng chứng đã commit theo namespace của message.
     *
     * @param sourceStream tên source stream
     * @param consumerGroup tên consumer group
     * @param streamMessageId Redis Stream ID
     * @return quyết định nếu đã lưu
     */
    public Optional<AuditEntry> find(String sourceStream, String consumerGroup, String streamMessageId) {
        return jdbc.query(SELECT_AUDIT, (result, row) -> new AuditEntry(
                result.getString("source_stream"), result.getString("consumer_group"),
                result.getString("stream_message_id"), result.getString("tenant_id"),
                result.getString("document_id"), result.getString("job_id"),
                (Integer) result.getObject("message_document_version"),
                (Integer) result.getObject("current_document_version"), result.getString("reason_code"),
                result.getString("decision"), result.getString("correlation_id"),
                result.getTimestamp("created_at").toInstant()),
                sourceStream, consumerGroup, streamMessageId).stream().findFirst();
    }

    /**
     * Bằng chứng terminal; không chứa nội dung PDF hoặc kho object.
     *
     * @param sourceStream nguồn message
     * @param consumerGroup nhóm consumer
     * @param streamMessageId Redis Stream ID
     * @param tenantId tenant từ event, nếu có
     * @param documentId document từ event, nếu có
     * @param jobId job từ event, nếu có
     * @param messageDocumentVersion version trong event, nếu có
     * @param currentDocumentVersion version đã xác minh, nếu được phép ghi
     * @param reasonCode mã lý do
     * @param decision quyết định terminal
     * @param correlationId correlation ID từ event, nếu có
     * @param createdAt thời điểm PostgreSQL ghi audit
     */
    public record AuditEntry(String sourceStream, String consumerGroup, String streamMessageId,
            String tenantId, String documentId, String jobId, Integer messageDocumentVersion,
            Integer currentDocumentVersion, String reasonCode, String decision,
            String correlationId, Instant createdAt) {
    }
}
