package com.linh.document.services.queue.impl;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.linh.document.constants.DocumentContract;
import com.linh.document.repository.ExtractionMessageAuditRepository;
import com.linh.document.utils.IngestionJobIds;
import org.springframework.data.redis.connection.stream.MapRecord;
import org.springframework.data.redis.core.StringRedisTemplate;

/** ACK thủ công có opt-in, chỉ sau khi cùng source message có durable extraction commit đã xác minh. */
final class SafeExtractionAcknowledger {
    private static final String PAYLOAD_FIELD = "payload";
    private static final int PREPARED_EVENT_VERSION = 2;
    private final StringRedisTemplate redis;
    private final ExtractionMessageAuditRepository audits;
    private final ObjectMapper mapper;

    SafeExtractionAcknowledger(StringRedisTemplate redis, ExtractionMessageAuditRepository audits, ObjectMapper mapper) {
        if (redis == null || audits == null || mapper == null) throw new IllegalArgumentException("ACK dependencies required");
        this.redis = redis;
        this.audits = audits;
        this.mapper = mapper;
    }

    boolean acknowledgeCommitted(MapRecord<String, String, String> message, String group) {
        if (message == null || !DocumentContract.INGEST_STREAM.equals(message.getStream())
                || group == null || group.isBlank() || message.getId() == null) return false;
        JsonNode event;
        try {
            event = mapper.readTree(message.getValue().get(PAYLOAD_FIELD));
        } catch (Exception error) {
            return false;
        }
        if (event == null || !event.isObject() || !DocumentContract.INGEST_EVENT.equals(event.path("event").asText())
                || !event.path("documentVersion").isInt()) return false;
        int eventVersion = event.path("eventVersion").asInt(-1);
        String tenant = event.path("tenantId").asText();
        String document = event.path("documentId").asText();
        int version = event.path("documentVersion").asInt();
        String job = event.path("jobId").asText();
        String preparedAttempt = eventVersion == PREPARED_EVENT_VERSION ? event.path("attemptId").asText() : null;
        if ((eventVersion != DocumentContract.EVENT_VERSION && eventVersion != PREPARED_EVENT_VERSION)
                || tenant.isBlank() || document.isBlank() || job.isBlank()
                || !IngestionJobIds.forIdentity(document, version).equals(job)
                || (eventVersion == PREPARED_EVENT_VERSION
                    && (!event.path("attemptId").isTextual() || preparedAttempt.isBlank()))) {
            return false;
        }
        String messageId = message.getId().getValue();
        if (!audits.hasVerifiedExtractionCommit(message.getStream(), group, messageId,
                tenant, document, version, job, preparedAttempt)) return false;
        Long acknowledged = redis.opsForStream().acknowledge(message.getStream(), group, message.getId());
        return acknowledged != null && acknowledged == 1L;
    }
}
