package com.linh.document.services.queue.impl;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.linh.document.constants.DocumentContract;
import com.linh.document.services.extraction.PdfExtractionException;
import com.linh.document.services.extraction.impl.DocumentExtractionProcessor;
import com.linh.document.services.extraction.impl.ExtractionMessageDecisionService;
import com.linh.document.services.extraction.impl.ExtractionMessageDecisionService.Decision;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.Range;
import org.springframework.data.domain.Range.Bound;
import org.springframework.data.redis.connection.stream.Consumer;
import org.springframework.data.redis.connection.stream.MapRecord;
import org.springframework.data.redis.connection.stream.PendingMessage;
import org.springframework.data.redis.connection.stream.PendingMessages;
import org.springframework.data.redis.connection.stream.ReadOffset;
import org.springframework.data.redis.connection.stream.StreamOffset;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** Nhận sự kiện ingestion ít nhất một lần và ACK sau khi PostgreSQL đã commit. */
@Component
public class RedisExtractionWorker {
    private static final String PAYLOAD = "payload";
    private static final String TENANT_ID = "tenantId";
    private static final String DOCUMENT_ID = "documentId";
    private static final String DOCUMENT_VERSION = "documentVersion";
    private static final String JOB_ID = "jobId";
    private static final String CORRELATION_ID = "correlationId";
    private static final String SOURCE_ID = "sourceId";
    private static final String DLQ_DEDUP_PREFIX = "document-ingestion-dlq:published:";
    private static final String DLQ_PUBLISH_SCRIPT = """
            if not redis.call('GET', KEYS[1]) then
                redis.call('XADD', KEYS[2], '*', ARGV[1], ARGV[2], ARGV[3], ARGV[4])
                redis.call('SET', KEYS[1], ARGV[5])
            end
            return 1
            """;
    private static final String QUARANTINE_PUBLISH_SCRIPT = """
            if not redis.call('GET', KEYS[1]) then
                redis.call('XADD', KEYS[2], '*',
                    'sourceId', ARGV[1], 'sourceStream', ARGV[2],
                    'reasonCode', ARGV[3], 'tenantId', ARGV[4],
                    'documentId', ARGV[5], 'jobId', ARGV[6],
                    'correlationId', ARGV[7], 'timestamp', ARGV[8])
                redis.call('SET', KEYS[1], ARGV[1])
            end
            return 1
            """;
    private final StringRedisTemplate redis;
    private final ObjectMapper mapper;
    private final DocumentExtractionProcessor processor;
    private final ExtractionMessageDecisionService decisions;
    private final String group;
    private final String consumer;
    private final long claimIdleMs;
    private final int maxAttempts;
    private final int pendingScanLimit;
    private final String quarantineStream;
    private final DefaultRedisScript<Long> dlqAndAckScript;
    private final DefaultRedisScript<Long> quarantinePublishScript;
    private String pendingCursor;

    /**
     * @param redis Redis Stream client
     * @param mapper bộ đọc event JSON
     * @param processor xử lý PDF và transaction Document
     * @param decisions phân loại lifecycle bằng PostgreSQL trước khi đọc PDF
     * @param group consumer group được cấu hình
     * @param consumer tên consumer được cấu hình
     * @param claimIdleMs thời gian tối thiểu trước khi nhận pending message
     * @param maxAttempts số lượt giao tối đa
     * @param pendingScanLimit số pending entries tối đa được xem mỗi poll
     * @param quarantineStream stream cách ly cấu hình riêng cho D03
     */
    public RedisExtractionWorker(StringRedisTemplate redis, ObjectMapper mapper,
            DocumentExtractionProcessor processor, ExtractionMessageDecisionService decisions,
            @Value("${document.worker.group}") String group,
            @Value("${document.worker.consumer}") String consumer,
            @Value("${document.worker.claim-idle-ms}") long claimIdleMs,
            @Value("${document.worker.max-attempts}") int maxAttempts,
            @Value("${document.worker.pending-scan-limit}") int pendingScanLimit,
            @Value("${document.worker.quarantine-stream}") String quarantineStream) {
        this.redis = redis;
        this.mapper = mapper;
        this.processor = processor;
        this.decisions = decisions;
        this.group = group;
        this.consumer = consumer;
        this.claimIdleMs = claimIdleMs;
        this.maxAttempts = maxAttempts;
        if (pendingScanLimit < 1) {
            throw new IllegalArgumentException("Pending scan limit must be positive");
        }
        this.pendingScanLimit = pendingScanLimit;
        this.quarantineStream = quarantineStream;
        this.dlqAndAckScript = new DefaultRedisScript<>(DLQ_PUBLISH_SCRIPT, Long.class);
        this.quarantinePublishScript = new DefaultRedisScript<>(QUARANTINE_PUBLISH_SCRIPT, Long.class);
    }

    /** Xem một tập pending hữu hạn, rồi tiếp tục nhận message mới trong cùng poll. */
    @Scheduled(fixedDelayString = "${document.worker.poll-ms}")
    public void poll() {
        if (!ensureGroup()) {
            return;
        }
        RuntimeException pendingFailure = null;
        try {
            processEligiblePending();
        } catch (RuntimeException error) {
            pendingFailure = error;
        }
        List<MapRecord<String, Object, Object>> fresh = redis.opsForStream().read(
                Consumer.from(group, consumer), StreamOffset.create(DocumentContract.INGEST_STREAM,
                        ReadOffset.lastConsumed()));
        if (fresh != null && !fresh.isEmpty()) {
            handle(fresh.get(0), 1);
        }
        if (pendingFailure != null) {
            throw pendingFailure;
        }
    }

    private void processEligiblePending() {
        Range<String> scanRange = pendingCursor == null ? Range.unbounded()
                : Range.rightUnbounded(Bound.exclusive(pendingCursor));
        PendingMessages pending = redis.opsForStream().pending(DocumentContract.INGEST_STREAM, group,
                scanRange, pendingScanLimit);
        if (pending == null || pending.size() == 0) {
            pendingCursor = null;
            return;
        }
        for (PendingMessage message : pending) {
            pendingCursor = message.getId().getValue();
            // Redis delivery count không chứng minh số lần ứng dụng xử lý message legacy.
            if (message.getTotalDeliveryCount() > maxAttempts) {
                continue;
            }
            long backoffMs = Math.multiplyExact(claimIdleMs,
                    Math.min(message.getTotalDeliveryCount(), maxAttempts));
            if (message.getElapsedTimeSinceLastDelivery().toMillis() >= backoffMs) {
                List<MapRecord<String, Object, Object>> claimed = redis.opsForStream().claim(
                        DocumentContract.INGEST_STREAM, group, consumer, Duration.ofMillis(backoffMs),
                        message.getId());
                if (claimed != null && !claimed.isEmpty()) {
                    handle(claimed.get(0), message.getTotalDeliveryCount() + 1);
                }
                return;
            }
        }
    }

    private boolean ensureGroup() {
        if (!Boolean.TRUE.equals(redis.hasKey(DocumentContract.INGEST_STREAM))) {
            return false;
        }
        try {
            redis.opsForStream().createGroup(DocumentContract.INGEST_STREAM, ReadOffset.from("0"), group);
            return true;
        } catch (RuntimeException error) {
            if (hasCauseMessage(error, "BUSYGROUP")) {
                return true;
            }
            if (hasCauseMessage(error, "no such key")) {
                return false;
            }
            throw error;
        }
    }

    private boolean hasCauseMessage(Throwable error, String marker) {
        Throwable cause = error;
        while (cause != null) {
            if (cause.getMessage() != null && cause.getMessage().contains(marker)) {
                return true;
            }
            cause = cause.getCause();
        }
        return false;
    }

    private void handle(MapRecord<String, Object, Object> record, long deliveries) {
        try {
            JsonNode event = mapper.readTree(String.valueOf(record.getValue().get(PAYLOAD)));
            String documentId = event.path(DOCUMENT_ID).asText();
            String tenantId = event.path(TENANT_ID).asText();
            int version = event.path(DOCUMENT_VERSION).asInt();
            String jobId = event.path(JOB_ID).asText();
            String correlationId = event.path(CORRELATION_ID).isMissingNode()
                    ? null : event.path(CORRELATION_ID).asText();
            if (documentId.isBlank() || tenantId.isBlank() || version < 1) {
                throw new IllegalArgumentException("Invalid ingestion event");
            }
            Decision decision = decisions.classify(DocumentContract.INGEST_STREAM, group,
                    record.getId().getValue(), tenantId, documentId, version, jobId, correlationId);
            if (decision == Decision.SKIP_ACK) {
                redis.opsForStream().acknowledge(DocumentContract.INGEST_STREAM, group, record.getId());
                return;
            }
            if (decision == Decision.TENANT_MISMATCH) {
                quarantineAndAck(record, tenantId, documentId, jobId, correlationId);
                return;
            }
            if (decision != Decision.PROCESS) {
                return;
            }
            try {
                processor.process(documentId, tenantId, version);
                if (processor.isRetryExhausted(documentId, tenantId, version)) {
                    moveToDlqAndAck(record);
                } else {
                    redis.opsForStream().acknowledge(DocumentContract.INGEST_STREAM, group, record.getId());
                }
            } catch (PdfExtractionException error) {
                redis.opsForStream().acknowledge(DocumentContract.INGEST_STREAM, group, record.getId());
            } catch (RuntimeException error) {
                if (deliveries >= maxAttempts) {
                    processor.failAfterRetries(documentId, tenantId, version);
                    moveToDlqAndAck(record);
                }
            }
        } catch (java.io.IOException | IllegalArgumentException error) {
            // Không ACK khi sự kiện không có định danh đủ để xác nhận failure trong PostgreSQL.
        }
    }

    private void moveToDlqAndAck(MapRecord<String, Object, Object> record) {
        String sourceId = record.getId().getValue();
        Long published = redis.execute(dlqAndAckScript,
                List.of(DLQ_DEDUP_PREFIX + sourceId, DocumentContract.INGEST_DLQ_STREAM),
                SOURCE_ID, sourceId, PAYLOAD, String.valueOf(record.getValue().get(PAYLOAD)),
                sourceId);
        if (!Long.valueOf(1L).equals(published)) {
            throw new IllegalStateException("DLQ publication not confirmed");
        }
        Long acknowledged = redis.opsForStream().acknowledge(DocumentContract.INGEST_STREAM,
                group, record.getId());
        if (!Long.valueOf(1L).equals(acknowledged)) {
            throw new IllegalStateException("DLQ acknowledgement not confirmed");
        }
    }

    private void quarantineAndAck(MapRecord<String, Object, Object> record,
            String tenantId, String documentId, String jobId, String correlationId) {
        String sourceId = record.getId().getValue();
        Long published = redis.execute(quarantinePublishScript,
                List.of(quarantineStream + ":published:" + sourceId, quarantineStream),
                sourceId, DocumentContract.INGEST_STREAM, DocumentContract.TENANT_MISMATCH,
                tenantId, documentId, jobId, correlationId == null ? "" : correlationId,
                Instant.now().toString());
        if (!Long.valueOf(1L).equals(published)) {
            throw new IllegalStateException("Security quarantine publication not confirmed");
        }
        Long acknowledged = redis.opsForStream().acknowledge(DocumentContract.INGEST_STREAM,
                group, record.getId());
        if (!Long.valueOf(1L).equals(acknowledged)) {
            throw new IllegalStateException("Security quarantine acknowledgement not confirmed");
        }
    }
}
