package com.linh.document.services.queue.impl;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.linh.document.constants.DocumentContract;
import com.linh.document.config.DocumentRedisConfiguration;
import com.linh.document.exception.DocumentException;
import com.linh.document.entity.Documents;
import com.linh.document.services.queue.IIngestionQueue;
import com.linh.document.utils.IngestionJobIds;
import java.time.Instant;
import java.nio.charset.StandardCharsets;
import java.util.List;
import io.lettuce.core.ScriptOutputType;
import io.lettuce.core.api.async.RedisAsyncCommands;
import io.lettuce.core.codec.ByteArrayCodec;
import io.lettuce.core.output.IntegerListOutput;
import io.lettuce.core.protocol.CommandArgs;
import io.lettuce.core.protocol.ProtocolKeyword;
import org.springframework.data.redis.connection.RedisConnection;
import org.springframework.data.redis.connection.lettuce.LettuceConnectionFactory;
import java.util.Map;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

/** Gửi một thông điệp xử lý dữ liệu cho mỗi phiên bản tài liệu vào Redis Stream. */
@Component
public class RedisIngestionQueueImpl implements IIngestionQueue {
    private static final String DEDUP_PREFIX = "document-ingestion:published:";
    private static final String PAYLOAD_FIELD = "payload";
    private static final String EVENT_FIELD = "event";
    private static final String EVENT_VERSION_FIELD = "eventVersion";
    private static final String JOB_ID_FIELD = "jobId";
    private static final String TENANT_ID_FIELD = "tenantId";
    private static final String DOCUMENT_ID_FIELD = "documentId";
    private static final String DOCUMENT_VERSION_FIELD = "documentVersion";
    private static final String OCCURRED_AT_FIELD = "occurredAt";
    private static final String ATTEMPT_ID_FIELD = "attemptId";
    private static final int PREPARED_EVENT_VERSION = 2;
    private static final String QUEUE_ERROR_CODE = "DOCUMENT_QUEUE_UNAVAILABLE";
    private static final String QUEUE_ERROR_MESSAGE = "Không thể đưa tài liệu vào hàng đợi";
    private static final String PUBLISH_SCRIPT = """
            if redis.call('EXISTS', KEYS[1]) == 1 then return 0 end
            redis.call('XADD', KEYS[2], '*', ARGV[1], ARGV[2])
            redis.call('SET', KEYS[1], ARGV[3])
            return 1
            """;
    private final StringRedisTemplate redis;
    private final ObjectMapper objectMapper;
    private final DefaultRedisScript<Long> script;

    /**
     * Cấu hình việc gửi thông điệp nguyên tử và loại bỏ trùng lặp.
     *
     * @param redis ứng dụng khách Redis
     * @param objectMapper bộ xử lý JSON
     */
    public RedisIngestionQueueImpl(@Qualifier(DocumentRedisConfiguration.PRODUCER_TEMPLATE)
            StringRedisTemplate redis, ObjectMapper objectMapper) {
        this.redis = redis;
        this.objectMapper = objectMapper;
        this.script = new DefaultRedisScript<>(PUBLISH_SCRIPT, Long.class);
    }

    /** {@inheritDoc} */
    @Override
    public void enqueue(Documents document) {
        String jobId = IngestionJobIds.forDocument(document);
        try {
            String payload = payload(document, jobId);
            redis.execute(script, java.util.List.of(DEDUP_PREFIX + jobId, DocumentContract.INGEST_STREAM),
                    PAYLOAD_FIELD, payload, jobId);
        } catch (JsonProcessingException | RuntimeException error) {
            throw new DocumentException(HttpStatus.SERVICE_UNAVAILABLE, QUEUE_ERROR_CODE, QUEUE_ERROR_MESSAGE);
        }
    }

    /* Candidate is deliberately not wired into the upload or replay path. */
    @SuppressWarnings("unchecked")
    boolean enqueueDurably(Documents document, long timeoutMillis) {
        if (timeoutMillis <= 0) throw new IllegalArgumentException("Invalid AOF timeout");
        if (!(redis.getConnectionFactory() instanceof LettuceConnectionFactory factory)
                || factory.getShareNativeConnection() || factory.getClusterConfiguration() != null) {
            throw new IllegalStateException("Dedicated standalone Redis connection required");
        }
        try (RedisConnection connection = factory.getConnection()) {
            Object nativeConnection = connection.getNativeConnection();
            if (!(nativeConnection instanceof RedisAsyncCommands<?, ?>)) {
                throw new IllegalStateException("Standalone Lettuce connection required");
            }
            var async = (RedisAsyncCommands<byte[], byte[]>) nativeConnection;
            var physical = async.getStatefulConnection();
            if (physical.getOptions().isAutoReconnect() || !physical.isOpen()) {
                throw new IllegalStateException("Redis automatic reconnect must be disabled");
            }
            String jobId = IngestionJobIds.forDocument(document);
            byte[][] keys = {bytes(DEDUP_PREFIX + jobId), bytes(DocumentContract.INGEST_STREAM)};
            byte[][] args = {bytes(PAYLOAD_FIELD), bytes(payload(document, jobId)), bytes(jobId)};
            Long published = physical.sync().eval(PUBLISH_SCRIPT, ScriptOutputType.INTEGER, keys, args);
            if (!Long.valueOf(1).equals(published)) return false;
            ProtocolKeyword waitaof = () -> bytes("WAITAOF");
            CommandArgs<byte[], byte[]> waitArgs = new CommandArgs<>(ByteArrayCodec.INSTANCE)
                    .add(1).add(0).add(timeoutMillis);
            List<Long> result = physical.sync().dispatch(waitaof,
                    new IntegerListOutput<>(ByteArrayCodec.INSTANCE), waitArgs);
            return result != null && result.size() == 2 && result.get(0) != null
                    && result.get(0) >= 1 && result.get(1) != null && result.get(1) >= 0;
        } catch (JsonProcessingException error) {
            throw new IllegalStateException("Unable to serialize publication", error);
        }
    }

    /* Initial prepared retry publication only; uncertain outcomes require reconciliation. */
    @SuppressWarnings("unchecked")
    boolean enqueuePreparedDurably(String tenant, String document, int version, String job, String attempt,
            long timeoutMillis) {
        if (timeoutMillis <= 0) throw new IllegalArgumentException("Invalid AOF timeout");
        if (!(redis.getConnectionFactory() instanceof LettuceConnectionFactory factory)
                || factory.getShareNativeConnection() || factory.getClusterConfiguration() != null) {
            throw new IllegalStateException("Dedicated standalone Redis connection required");
        }
        try (RedisConnection connection = factory.getConnection()) {
            Object nativeConnection = connection.getNativeConnection();
            if (!(nativeConnection instanceof RedisAsyncCommands<?, ?>)) {
                throw new IllegalStateException("Standalone Lettuce connection required");
            }
            var async = (RedisAsyncCommands<byte[], byte[]>) nativeConnection;
            var physical = async.getStatefulConnection();
            if (physical.getOptions().isAutoReconnect() || !physical.isOpen()) {
                throw new IllegalStateException("Redis automatic reconnect must be disabled");
            }
            String event = objectMapper.writeValueAsString(Map.of(
                    EVENT_FIELD, DocumentContract.INGEST_EVENT, EVENT_VERSION_FIELD, PREPARED_EVENT_VERSION,
                    JOB_ID_FIELD, job, TENANT_ID_FIELD, tenant, DOCUMENT_ID_FIELD, document,
                    DOCUMENT_VERSION_FIELD, version, ATTEMPT_ID_FIELD, attempt, OCCURRED_AT_FIELD, Instant.now().toString()));
            String entry = physical.sync().xadd(bytes(DocumentContract.INGEST_STREAM),
                    Map.of(bytes(PAYLOAD_FIELD), bytes(event)));
            if (entry == null || entry.isBlank() || !physical.isOpen()) return false;
            ProtocolKeyword waitaof = () -> bytes("WAITAOF");
            CommandArgs<byte[], byte[]> args = new CommandArgs<>(ByteArrayCodec.INSTANCE)
                    .add(1).add(0).add(timeoutMillis);
            List<Long> result = physical.sync().dispatch(waitaof,
                    new IntegerListOutput<>(ByteArrayCodec.INSTANCE), args);
            return result != null && result.size() == 2 && result.get(0) != null
                    && result.get(0) >= 1 && result.get(1) != null && result.get(1) >= 0;
        } catch (JsonProcessingException error) {
            throw new IllegalStateException("Unable to serialize prepared publication", error);
        }
    }

    private String payload(Documents document, String jobId) throws JsonProcessingException {
        return objectMapper.writeValueAsString(Map.of(
                EVENT_FIELD, DocumentContract.INGEST_EVENT,
                EVENT_VERSION_FIELD, DocumentContract.EVENT_VERSION,
                JOB_ID_FIELD, jobId,
                TENANT_ID_FIELD, document.tenantId(),
                DOCUMENT_ID_FIELD, document.documentId(),
                DOCUMENT_VERSION_FIELD, document.documentVersion(),
                OCCURRED_AT_FIELD, Instant.now().toString()));
    }

    private byte[] bytes(String value) {
        return value.getBytes(StandardCharsets.UTF_8);
    }
}
