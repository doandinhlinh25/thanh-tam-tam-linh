package com.linh.document.services.queue.impl;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.linh.document.constants.DocumentContract;
import com.linh.document.repository.ExtractionAttemptsRepository;
import com.linh.document.repository.ExtractionMessageAuditRepository;
import com.linh.document.services.extraction.impl.ExtractionReservationService;
import com.linh.document.utils.IngestionJobIds;
import java.net.URI;
import java.util.Map;
import java.util.UUID;
import org.bson.Document;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.data.mongodb.MongoTransactionManager;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.SimpleMongoClientDatabaseFactory;
import org.springframework.data.redis.connection.stream.Consumer;
import org.springframework.data.redis.connection.stream.MapRecord;
import org.springframework.data.redis.connection.stream.ReadOffset;
import org.springframework.data.redis.connection.stream.StreamOffset;
import org.springframework.data.redis.connection.stream.StreamReadOptions;
import org.springframework.data.redis.connection.lettuce.LettuceConnectionFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.transaction.support.TransactionTemplate;
/** Checks that Redis ACK requires source-bound durable extraction evidence. */
class SafeExtractionAcknowledgerTest {
    private static SimpleMongoClientDatabaseFactory mongoFactory;
    private static MongoTemplate mongo;
    private static LettuceConnectionFactory redisFactory;
    private static StringRedisTemplate redis;

    @BeforeAll
    static void connect() {
        String uri = System.getenv("DOCUMENT_PAGES_TEST_MONGODB_URI");
        String port = System.getenv("P03_REDIS_PORT");
        Assumptions.assumeTrue(uri != null && port != null, "Isolated MongoDB and Redis fixtures required");
        assertEquals("127.0.0.1", URI.create(uri).getHost());
        assertEquals("/d03_pages_fixture", URI.create(uri).getPath());
        mongoFactory = new SimpleMongoClientDatabaseFactory(uri);
        mongo = new MongoTemplate(mongoFactory);
        redisFactory = new LettuceConnectionFactory("127.0.0.1", Integer.parseInt(port));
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
    void sourceRemainsPendingUntilMatchingCommittedPagesAndAuditAreDurable() {
        String suffix = UUID.randomUUID().toString();
        String tenant = "ack-" + suffix;
        String document = suffix;
        String job = IngestionJobIds.forIdentity(document, 1);
        String attempt = "attempt-" + suffix;
        String owner = "worker-" + suffix;
        String group = "ack-" + suffix;
        String stream = DocumentContract.INGEST_STREAM;
        String payload = "{\"event\":\"" + DocumentContract.INGEST_EVENT
                + "\",\"eventVersion\":2,\"tenantId\":\"" + tenant + "\",\"documentId\":\""
                + document + "\",\"documentVersion\":1,\"jobId\":\"" + job + "\",\"attemptId\":\""
                + attempt + "\"}";
        redis.opsForStream().add(MapRecord.create(stream, Map.of("payload", "bootstrap")));
        redis.opsForStream().createGroup(stream, ReadOffset.latest(), group);
        var redisId = redis.opsForStream().add(MapRecord.create(stream, Map.of("payload", payload)));
        assertNotNull(redisId);
        var records = redis.<String, String>opsForStream().read(Consumer.from(group, "ack-worker"),
                StreamReadOptions.empty().count(1), StreamOffset.create(stream, ReadOffset.lastConsumed()));
        assertNotNull(records);
        assertEquals(1, records.size());
        var message = records.get(0);
        assertEquals(1, redis.opsForStream().pending(stream, group).getTotalPendingMessages());

        var audits = new ExtractionMessageAuditRepository(mongo);
        audits.observe(stream, group, redisId.getValue(), tenant, document, 1, job);
        var mapper = new ObjectMapper();
        var worker = new RedisExtractionWorker(new ExtractionAttemptsRepository(mongo),
                new ExtractionReservationService(mongo, new TransactionTemplate(new MongoTransactionManager(mongoFactory))),
                mapper, audits);
        var acknowledger = new SafeExtractionAcknowledger(redis, audits, mapper);
        var listener = new RedisExtractionStreamListener(worker, null, group, "ack-worker", acknowledger);
        listener.onMessage(message);
        assertEquals(1, redis.opsForStream().pending(stream, group).getTotalPendingMessages());

        Document source = new Document("stream", stream).append("group", group).append("messageId", redisId.getValue());
        mongo.getCollection("documents").insertOne(new Document("_id", document).append("tenantId", tenant)
                .append("documentVersion", 1).append("status", "PROCESSING").append("pageCount", 1));
        mongo.getCollection("ingestion_jobs").insertOne(new Document("_id", job).append("tenantId", tenant)
                .append("documentId", document).append("documentVersion", 1).append("status", "PROCESSING")
                .append("attemptToken", attempt).append("ownerId", owner).append("fencingToken", 1L));
        mongo.getCollection("extraction_message_attempts").insertOne(new Document("_id", job).append("tenantId", tenant)
                .append("documentId", document).append("documentVersion", 1).append("registration", "D03_REGISTERED")
                .append("state", "EXTRACTED").append("reservationId", attempt).append("extractionOperationId", attempt)
                .append("ownerId", owner).append("fencingToken", 1L).append("reservationSource", source)
                .append("extractionPageCount", 1));
        mongo.getCollection("extracted_pages").insertOne(new Document("tenantId", tenant).append("documentId", document)
                .append("documentVersion", 1).append("jobId", job).append("extractionOperationId", attempt)
                .append("pageNumber", 1).append("extractedText", "synthetic committed page"));
        mongo.getCollection("extraction_message_audit").updateOne(
                new Document("_id", source).append("tenantId", tenant).append("documentId", document)
                        .append("documentVersion", 1).append("jobId", job),
                new Document("$set", new Document("decision", "EXTRACTION_COMMITTED").append("verification", "VERIFIED")
                        .append("reservationId", attempt).append("ownerId", owner).append("fencingToken", 1L)));

        listener.onMessage(message);
        assertEquals(0, redis.opsForStream().pending(stream, group).getTotalPendingMessages());
    }
}
