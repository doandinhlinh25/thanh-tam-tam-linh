package com.linh.document.services.queue.impl;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.linh.document.repository.DocumentsRepository;
import java.net.URI;
import java.util.Map;
import java.util.UUID;
import org.bson.Document;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.data.domain.Range;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.SimpleMongoClientDatabaseFactory;
import org.springframework.data.redis.connection.RedisStandaloneConfiguration;
import org.springframework.data.redis.connection.lettuce.LettuceClientConfiguration;
import org.springframework.data.redis.connection.lettuce.LettuceConnectionFactory;
import org.springframework.data.redis.core.StringRedisTemplate;

class DeadLetterPublicationDispatcherTest {
    private static final String HOST = "127.0.0.1";
    private static SimpleMongoClientDatabaseFactory mongoFactory;
    private static MongoTemplate mongo;
    private static LettuceConnectionFactory redisFactory;
    private static StringRedisTemplate redis;

    @BeforeAll
    static void connect() {
        String uri = System.getenv("DOCUMENT_PAGES_TEST_MONGODB_URI");
        String port = System.getenv("P03_REDIS_PORT");
        Assumptions.assumeTrue(uri != null && port != null, "Isolated MongoDB and AOF Redis fixtures required");
        assertEquals(HOST, URI.create(uri).getHost());
        assertEquals("/d03_pages_fixture", URI.create(uri).getPath());
        mongoFactory = new SimpleMongoClientDatabaseFactory(uri.replace("/d03_pages_fixture",
                "/d03_dlq_dispatcher_" + UUID.randomUUID().toString().replace("-", "")));
        mongo = new MongoTemplate(mongoFactory);
        var client = LettuceClientConfiguration.builder().clientOptions(
                io.lettuce.core.ClientOptions.builder().autoReconnect(false).build()).build();
        redisFactory = new LettuceConnectionFactory(new RedisStandaloneConfiguration(HOST, Integer.parseInt(port)), client);
        redisFactory.setShareNativeConnection(false);
        redisFactory.afterPropertiesSet();
        redis = new StringRedisTemplate(redisFactory);
        redis.afterPropertiesSet();
    }

    @AfterAll
    static void close() throws Exception {
        if (redisFactory != null) redisFactory.destroy();
        if (mongoFactory != null) mongoFactory.destroy();
    }

    @Test
    void publishesOnlyPolicyTerminalIntentAndConfirmsStableMinimalRecord() throws Exception {
        String suffix = UUID.randomUUID().toString();
        String job = "job-" + suffix;
        String identity = "dlq-" + suffix;
        Document source = new Document("namespace", "document-service").append("stream", "document-ingestion")
                .append("group", "dlq-group-" + suffix).append("messageId", "3-0");
        Document obligation = new Document("identity", identity).append("state", "PENDING")
                .append("reason", "RETRY_EXHAUSTED").append("source", source).append("tenantId", "tenant-" + suffix)
                .append("documentId", "document-" + suffix).append("documentVersion", 1).append("jobId", job)
                .append("reservationId", "reservation-" + suffix).append("fencingToken", 5L)
                .append("createdAt", new java.util.Date());
        mongo.getCollection(DocumentsRepository.INGESTION_INTENTS).insertOne(new Document("_id", job).append("deadLetterPublication", obligation));

        var dispatcher = new DeadLetterPublicationDispatcher(mongo, redis, new ObjectMapper(), 100, 5000, 3000);
        assertTrue(dispatcher.dispatchPending(100) >= 1);

        Document persisted = mongo.getCollection(DocumentsRepository.INGESTION_INTENTS).find(new Document("_id", job)).first();
        Document publication = persisted.get("deadLetterPublication", Document.class);
        assertEquals("CONFIRMED", publication.getString("state"));
        assertNotNull(publication.getString("claimToken"));
        assertEquals(1L, ((Number) publication.get("claimFence")).longValue());
        var records = redis.<String, String>opsForStream().range(TerminalStreamPublisher.DEAD_LETTER_STREAM,
                Range.closed("-", "+"));
        var matches = records.stream().filter(record -> identity.equals(record.getValue().get("identity"))).toList();
        assertEquals(1, matches.size());
        var payload = new ObjectMapper().readTree(matches.get(0).getValue().get("payload"));
        assertEquals("RETRY_EXHAUSTED", payload.path("reason").asText());
        assertEquals(job, payload.path("jobId").asText());
        assertFalse(payload.has("pdf"));
        assertFalse(payload.has("credentials"));
        assertEquals("document-ingestion", payload.path("source").path("stream").asText());
        dispatcher.dispatchPending(100);
        assertEquals(1L, redis.<String, String>opsForStream().range(TerminalStreamPublisher.DEAD_LETTER_STREAM,
                Range.closed("-", "+")).stream()
                .filter(record -> identity.equals(record.getValue().get("identity"))).count());
    }

    @Test
    void rejectsNonPolicyDeadLetterReasonWithoutPublishing() {
        String job = "job-" + UUID.randomUUID();
        mongo.getCollection(DocumentsRepository.INGESTION_INTENTS).insertOne(new Document("_id", job).append("deadLetterPublication",
                new Document("identity", "identity-" + job).append("state", "PENDING")
                        .append("reason", "TENANT_MISMATCH")));
        var dispatcher = new DeadLetterPublicationDispatcher(mongo, redis, new ObjectMapper(), 100, 5000, 3000);
        dispatcher.dispatchPending(100);
        assertEquals("PENDING", mongo.getCollection(DocumentsRepository.INGESTION_INTENTS).find(new Document("_id", job)).first()
                .get("deadLetterPublication", Document.class).getString("state"));
        assertTrue(redis.<String, String>opsForStream().range(TerminalStreamPublisher.DEAD_LETTER_STREAM,
                Range.closed("-", "+")).stream().noneMatch(record -> record.getValue().containsKey("identity")
                        && record.getValue().get("identity").equals("identity-" + job)));
    }

    @Test
    void expiredDeadLetterClaimRecoversAfterRedisOutage() throws Exception {
        String suffix = UUID.randomUUID().toString();
        String job = "job-recovery-" + suffix;
        String identity = "dlq-recovery-" + suffix;
        Document source = new Document("namespace", "document-service").append("stream", "document-ingestion")
                .append("group", "dlq-recovery-group-" + suffix).append("messageId", "4-0");
        Document obligation = new Document("identity", identity).append("state", "PENDING")
                .append("reason", "RETRY_EXHAUSTED").append("source", source).append("tenantId", "tenant-" + suffix)
                .append("documentId", "document-" + suffix).append("documentVersion", 1).append("jobId", job)
                .append("reservationId", "reservation-" + suffix).append("fencingToken", 5L)
                .append("createdAt", new java.util.Date());
        mongo.getCollection(DocumentsRepository.INGESTION_INTENTS).insertOne(new Document("_id", job)
                .append("deadLetterPublication", obligation));

        var unavailableFactory = new LettuceConnectionFactory(new RedisStandaloneConfiguration(HOST, 1),
                LettuceClientConfiguration.builder().clientOptions(
                        io.lettuce.core.ClientOptions.builder().autoReconnect(false).build()).build());
        unavailableFactory.setShareNativeConnection(false);
        unavailableFactory.afterPropertiesSet();
        try {
            var unavailableRedis = new StringRedisTemplate(unavailableFactory);
            unavailableRedis.afterPropertiesSet();
            var unavailableDispatcher = new DeadLetterPublicationDispatcher(mongo, unavailableRedis,
                    new ObjectMapper(), 100, 1000, 100);
            assertEquals(0, unavailableDispatcher.dispatchPending(100));
        } finally {
            unavailableFactory.destroy();
        }
        Document claimed = mongo.getCollection(DocumentsRepository.INGESTION_INTENTS).find(new Document("_id", job)).first();
        assertEquals("CLAIMED", claimed.get("deadLetterPublication", Document.class).getString("state"));
        Thread.sleep(1100L);
        var recovery = new DeadLetterPublicationDispatcher(mongo, redis, new ObjectMapper(), 100, 1000, 3000);
        assertTrue(recovery.dispatchPending(100) >= 1);
        Document recovered = mongo.getCollection(DocumentsRepository.INGESTION_INTENTS).find(new Document("_id", job)).first();
        assertEquals("CONFIRMED", recovered.get("deadLetterPublication", Document.class).getString("state"));
        assertEquals(2L, ((Number) recovered.get("deadLetterPublication", Document.class).get("claimFence")).longValue());
        assertEquals(1L, redis.<String, String>opsForStream().range(TerminalStreamPublisher.DEAD_LETTER_STREAM,
                Range.closed("-", "+")).stream()
                .filter(record -> identity.equals(record.getValue().get("identity"))).count());
    }
}
