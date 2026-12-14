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
        TerminalMessage parsed = parse(message, group);
        return parsed != null && audits.hasVerifiedExtractionCommit(parsed.stream(), parsed.group(), parsed.messageId(),
                parsed.tenant(), parsed.document(), parsed.version(), parsed.job(), parsed.preparedAttempt())
                && acknowledge(parsed.stream(), parsed.group(), message);
    }

    boolean acknowledgeTerminal(MapRecord<String, String, String> message, String group) {
        TerminalMessage parsed = parse(message, group);
        return parsed != null && audits.hasConfirmedTerminalObligations(parsed.stream(), parsed.group(), parsed.messageId(),
                parsed.tenant(), parsed.document(), parsed.version(), parsed.job())
                && acknowledge(parsed.stream(), parsed.group(), message);
    }

    private TerminalMessage parse(MapRecord<String, String, String> message, String group) {
        if (message == null || !DocumentContract.INGEST_STREAM.equals(message.getStream())
                || group == null || group.isBlank() || message.getId() == null || message.getValue() == null) return null;
        JsonNode event;
        try {
            event = mapper.readTree(message.getValue().get(PAYLOAD_FIELD));
        } catch (Exception error) {
            return null;
        }
        if (event == null || !event.isObject() || !DocumentContract.INGEST_EVENT.equals(event.path("event").asText())
                || !event.path("documentVersion").isInt()) return null;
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
            return null;
        }
        String messageId = message.getId().getValue();
        return new TerminalMessage(message.getStream(), group, messageId, tenant, document, version, job, preparedAttempt);
    }

    private boolean acknowledge(String stream, String group, MapRecord<String, String, String> message) {
        Long acknowledged = redis.opsForStream().acknowledge(stream, group, message.getId());
        return acknowledged != null && acknowledged == 1L;
    }

    private record TerminalMessage(String stream, String group, String messageId, String tenant, String document,
            int version, String job, String preparedAttempt) {
    }
}
