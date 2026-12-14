package com.linh.document.services.queue.impl;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.linh.document.repository.ExtractionMessageAuditRepository;
import com.linh.document.utils.IngestionJobIds;
import java.net.URI;
import java.util.UUID;
import org.bson.Document;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.SimpleMongoClientDatabaseFactory;
import org.springframework.data.redis.connection.RedisStandaloneConfiguration;
import org.springframework.data.redis.connection.lettuce.LettuceClientConfiguration;
import org.springframework.data.redis.connection.lettuce.LettuceConnectionFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.domain.Range;

class QuarantinePublicationDispatcherTest {
    private static final String HOST = "127.0.0.1";
    private static final String MONGO_ENV = "DOCUMENT_PAGES_TEST_MONGODB_URI";
    private static final String REDIS_ENV = "P03_REDIS_PORT";
    private static SimpleMongoClientDatabaseFactory mongoFactory;
    private static MongoTemplate mongo;
    private static LettuceConnectionFactory redisFactory;
    private static StringRedisTemplate redis;

    @BeforeAll
    static void connect() {
        String uri = System.getenv(MONGO_ENV);
        String port = System.getenv(REDIS_ENV);
        Assumptions.assumeTrue(uri != null && port != null, "Isolated MongoDB and AOF Redis fixtures required");
        assertEquals(HOST, URI.create(uri).getHost());
        assertEquals("/d03_pages_fixture", URI.create(uri).getPath());
        mongoFactory = new SimpleMongoClientDatabaseFactory(uri);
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
    void verifiedTenantMismatchPublishesMinimalRecordAndConfirmsSameIntentOnce() throws Exception {
        String suffix = UUID.randomUUID().toString();
        String tenant = "declared-tenant-" + suffix;
        String document = "quarantine-document-" + suffix;
        String group = "quarantine-group-" + suffix;
        String messageId = "1-0";
        String job = IngestionJobIds.forIdentity(document, 1);
        String stream = "document-ingestion";
        Document source = new Document("stream", stream).append("group", group).append("messageId", messageId);
        mongo.getCollection("documents").insertOne(new Document("_id", document).append("tenantId", "actual-tenant")
                .append("documentVersion", 1).append("status", "PROCESSING"));
        var audits = new ExtractionMessageAuditRepository(mongo);
        audits.observe(stream, group, messageId, tenant, document, 1, job);
        audits.classifyDocument(stream, group, messageId, tenant, document, 1, job);
        Document observed = mongo.getCollection("extraction_message_audit").find(new Document("_id", source)).first();
        String identity = observed.get("quarantinePublication", Document.class).getString("identity");
        assertNotNull(identity);

        var dispatcher = new QuarantinePublicationDispatcher(mongo, redis, new ObjectMapper(), 10, 5000, 3000);
        assertTrue(dispatcher.dispatchPending(10) >= 1);
        assertEquals(0, dispatcher.dispatchPending(10));

        Document confirmed = mongo.getCollection("extraction_message_audit").find(new Document("_id", source)).first();
        assertEquals("CONFIRMED", confirmed.get("quarantinePublication", Document.class).getString("state"));
        var records = redis.<String, String>opsForStream().range(TerminalStreamPublisher.QUARANTINE_STREAM, Range.closed("-", "+"));
        var matches = records.stream().filter(record -> identity.equals(record.getValue().get("identity"))).toList();
        assertEquals(1, matches.size());
        var payload = new ObjectMapper().readTree(matches.get(0).getValue().get("payload"));
        assertEquals(identity, payload.path("identity").asText());
        assertEquals("TENANT_MISMATCH", payload.path("reason").asText());
        assertEquals(stream, payload.path("source").path("stream").asText());
        assertFalse(payload.has("tenantId"));
        assertFalse(payload.has("documentId"));
        assertFalse(payload.has("rawPayload"));
        assertTrue(confirmed.get("quarantinePublication", Document.class).containsKey("confirmedAt"));
    }
}
