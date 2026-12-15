package com.linh.document.services.queue.impl;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.linh.document.constants.DocumentContract;
import com.linh.document.repository.ExtractionAttemptsRepository;
import com.linh.document.repository.ExtractionMessageAuditRepository;
import com.linh.document.repository.DocumentsRepository;
import com.linh.document.services.extraction.impl.ExtractionReservationService;
import com.linh.document.utils.IngestionJobIds;
import java.net.URI;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import org.bson.Document;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.data.mongodb.MongoTransactionManager;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.SimpleMongoClientDatabaseFactory;
import org.springframework.data.domain.Range;
import org.springframework.data.redis.connection.stream.Consumer;
import org.springframework.data.redis.connection.stream.MapRecord;
import org.springframework.data.redis.connection.stream.ReadOffset;
import org.springframework.data.redis.connection.stream.StreamOffset;
import org.springframework.data.redis.connection.stream.StreamReadOptions;
import org.springframework.data.redis.connection.lettuce.LettuceConnectionFactory;
import org.springframework.data.redis.connection.lettuce.LettuceClientConfiguration;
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
        mongoFactory = new SimpleMongoClientDatabaseFactory(uri.replace("/d03_pages_fixture",
                "/d03_safe_ack_" + UUID.randomUUID().toString().replace("-", "")));
        mongo = new MongoTemplate(mongoFactory);
        var client = LettuceClientConfiguration.builder().clientOptions(
                io.lettuce.core.ClientOptions.builder().autoReconnect(false).build()).build();
        redisFactory = new LettuceConnectionFactory(
                new org.springframework.data.redis.connection.RedisStandaloneConfiguration("127.0.0.1", Integer.parseInt(port)),
                client);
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
    void sourceRemainsPendingUntilMatchingCommittedPagesAndAuditAreDurable() throws Exception {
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

        try (var proxy = new RedisPublicationResponseLossTest.ResponseDroppingProxy(Integer.parseInt(System.getenv("P03_REDIS_PORT")), "XACK")) {
            var proxied = new LettuceConnectionFactory(new org.springframework.data.redis.connection.RedisStandaloneConfiguration("127.0.0.1", proxy.port()),
                    LettuceClientConfiguration.builder().clientOptions(io.lettuce.core.ClientOptions.builder().autoReconnect(false).build()).build());
            proxied.setShareNativeConnection(false);
            proxied.afterPropertiesSet();
            try {
                var proxyRedis = new StringRedisTemplate(proxied);
                proxyRedis.afterPropertiesSet();
                var uncertainAck = new SafeExtractionAcknowledger(proxyRedis, audits, mapper);
                proxy.arm();
                assertThrows(RuntimeException.class, () -> uncertainAck.acknowledgeCommitted(message, group));
                assertTrue(proxy.droppedSignal().await(10, TimeUnit.SECONDS));
                assertEquals(0, redis.opsForStream().pending(stream, group).getTotalPendingMessages());
                assertFalse(acknowledger.acknowledgeCommitted(message, group));
            } finally { proxied.destroy(); }
        }
    }

    @Test
    void verifiedTenantMismatchIsAckedOnlyAfterQuarantineAofConfirmation() {
        String suffix = UUID.randomUUID().toString();
        String tenant = "declared-tenant-" + suffix;
        String document = "quarantine-ack-" + suffix;
        String job = IngestionJobIds.forIdentity(document, 1);
        String group = "quarantine-ack-group-" + suffix;
        String stream = DocumentContract.INGEST_STREAM;
        String payload = "{\"event\":\"" + DocumentContract.INGEST_EVENT + "\",\"eventVersion\":1,"
                + "\"tenantId\":\"" + tenant + "\",\"documentId\":\"" + document
                + "\",\"documentVersion\":1,\"jobId\":\"" + job + "\"}";
        redis.opsForStream().add(MapRecord.create(stream, Map.of("payload", "bootstrap")));
        redis.opsForStream().createGroup(stream, ReadOffset.latest(), group);
        var messageId = redis.opsForStream().add(MapRecord.create(stream, Map.of("payload", payload)));
        var records = redis.<String, String>opsForStream().read(Consumer.from(group, "quarantine-ack-worker"),
                StreamReadOptions.empty().count(1), StreamOffset.create(stream, ReadOffset.lastConsumed()));
        var message = records.get(0);
        assertEquals(1, redis.opsForStream().pending(stream, group).getTotalPendingMessages());

        mongo.getCollection("documents").insertOne(new Document("_id", document).append("tenantId", "actual-tenant")
                .append("documentVersion", 1).append("status", "PROCESSING"));
        var audits = new ExtractionMessageAuditRepository(mongo);
        audits.observe(stream, group, messageId.getValue(), tenant, document, 1, job);
        audits.classifyDocument(stream, group, messageId.getValue(), tenant, document, 1, job);

        var dedicated = new LettuceConnectionFactory(new org.springframework.data.redis.connection.RedisStandaloneConfiguration(
                "127.0.0.1", Integer.parseInt(System.getenv("P03_REDIS_PORT"))),
                LettuceClientConfiguration.builder().clientOptions(
                        io.lettuce.core.ClientOptions.builder().autoReconnect(false).build()).build());
        dedicated.setShareNativeConnection(false);
        dedicated.afterPropertiesSet();
        try {
            var quarantineRedis = new StringRedisTemplate(dedicated);
            quarantineRedis.afterPropertiesSet();
            var dispatcher = new QuarantinePublicationDispatcher(mongo, quarantineRedis, new ObjectMapper(), 10, 5000, 3000);
            assertTrue(dispatcher.dispatchPending(10) >= 1);
        } finally {
            dedicated.destroy();
        }

        var worker = new RedisExtractionWorker(new ExtractionAttemptsRepository(mongo),
                new ExtractionReservationService(mongo, new TransactionTemplate(new MongoTransactionManager(mongoFactory))),
                new ObjectMapper(), audits);
        var acknowledger = new SafeExtractionAcknowledger(redis, audits, new ObjectMapper());
        new RedisExtractionStreamListener(worker, null, group, "quarantine-ack-worker", acknowledger).onMessage(message);
        assertEquals(0, redis.opsForStream().pending(stream, group).getTotalPendingMessages());
        assertTrue(mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first() == null);
        Document source = new Document("stream", stream).append("group", group).append("messageId", messageId.getValue());
        assertEquals("CONFIRMED", mongo.getCollection("extraction_message_audit").find(new Document("_id", source)).first()
                .get("quarantinePublication", Document.class).getString("state"));
    }

    @Test
    void terminalMessageIsAcknowledgedOnlyAfterBothRuntimePublicationsAreConfirmed() {
        var pending = terminalMessage("PENDING");
        var acknowledger = new SafeExtractionAcknowledger(redis, new ExtractionMessageAuditRepository(mongo), new ObjectMapper());
        assertFalse(acknowledger.acknowledgeTerminal(pending.message(), pending.group()));
        assertEquals(1, redis.opsForStream().pending(pending.stream(), pending.group()).getTotalPendingMessages());

        Document source = new Document("stream", pending.stream()).append("group", pending.group())
                .append("messageId", pending.message().getId().getValue());
        var terminalDispatcher = new TerminalPublicationDispatcher(mongo, redis, new ObjectMapper(), 100, 5000, 3000);
        assertTrue(terminalDispatcher.dispatchPending(100) >= 1);
        assertEquals("CONFIRMED", mongo.getCollection(DocumentsRepository.INGESTION_INTENTS)
                .find(new Document("_id", pending.job())).first()
                .get("terminalPublication", Document.class).getString("state"));
        String terminalIdentity = mongo.getCollection(DocumentsRepository.INGESTION_INTENTS)
                .find(new Document("_id", pending.job())).first()
                .get("terminalPublication", Document.class).getString("identity");
        assertEquals(1L, redis.<String, String>opsForStream().range(TerminalStreamPublisher.TERMINAL_STREAM,
                Range.closed("-", "+")).stream()
                .filter(record -> terminalIdentity.equals(record.getValue().get("identity"))).count());
        var worker = new RedisExtractionWorker(new ExtractionAttemptsRepository(mongo),
                new ExtractionReservationService(mongo, new TransactionTemplate(new MongoTransactionManager(mongoFactory))),
                new ObjectMapper(), new ExtractionMessageAuditRepository(mongo));
        new RedisExtractionStreamListener(worker, null, pending.group(), "terminal-ack-worker", acknowledger)
                .onMessage(pending.message());
        assertEquals(0, redis.opsForStream().pending(pending.stream(), pending.group()).getTotalPendingMessages());
        assertNotNull(mongo.getCollection("extraction_message_audit").find(new Document("_id", source)).first());
    }

    @Test
    void verifiedStaleAndDeletedMessagesAreSkippedAndAcknowledgedWithoutReservations() {
        assertLifecycleSkipAcknowledged("PROCESSING", 2, "STALE_DOCUMENT_VERSION");
        assertLifecycleSkipAcknowledged("DELETED", 1, "DOCUMENT_DELETED");
    }

    private void assertLifecycleSkipAcknowledged(String documentStatus, int currentVersion, String expectedReason) {
        String suffix = UUID.randomUUID().toString();
        String tenant = "lifecycle-skip-" + suffix;
        String document = "lifecycle-document-" + suffix;
        String job = IngestionJobIds.forIdentity(document, 1);
        String group = "lifecycle-skip-group-" + suffix;
        String stream = DocumentContract.INGEST_STREAM;
        String payload = "{\"event\":\"" + DocumentContract.INGEST_EVENT + "\",\"eventVersion\":1,"
                + "\"tenantId\":\"" + tenant + "\",\"documentId\":\"" + document
                + "\",\"documentVersion\":1,\"jobId\":\"" + job + "\"}";
        redis.opsForStream().add(MapRecord.create(stream, Map.of("payload", "bootstrap")));
        redis.opsForStream().createGroup(stream, ReadOffset.latest(), group);
        var messageId = redis.opsForStream().add(MapRecord.create(stream, Map.of("payload", payload)));
        var records = redis.<String, String>opsForStream().read(Consumer.from(group, "lifecycle-skip-worker"),
                StreamReadOptions.empty().count(1), StreamOffset.create(stream, ReadOffset.lastConsumed()));
        assertEquals(1, records.size());
        Document source = new Document("stream", stream).append("group", group).append("messageId", messageId.getValue());
        mongo.getCollection("documents").insertOne(new Document("_id", document).append("tenantId", tenant)
                .append("documentVersion", currentVersion).append("status", documentStatus).append("pageCount", 0));
        mongo.getCollection(ExtractionAttemptsRepository.COLLECTION).insertOne(new Document("_id", job).append("tenantId", tenant)
                .append("documentId", document).append("documentVersion", 1).append("registration", "D03_REGISTERED")
                .append("state", "REGISTERED").append("attemptCount", 0).append("fencingToken", 0L));

        var audits = new ExtractionMessageAuditRepository(mongo);
        var mapper = new ObjectMapper();
        var worker = new RedisExtractionWorker(new ExtractionAttemptsRepository(mongo),
                new ExtractionReservationService(mongo,
                        new TransactionTemplate(new MongoTransactionManager(mongoFactory))), mapper, audits);
        var acknowledger = new SafeExtractionAcknowledger(redis, audits, mapper);
        new RedisExtractionStreamListener(worker, null, group, "lifecycle-skip-worker", acknowledger).onMessage(records.get(0));

        Document audit = mongo.getCollection("extraction_message_audit").find(new Document("_id", source)).first();
        assertEquals("TERMINAL", audit.getString("decision"));
        assertEquals("VERIFIED", audit.getString("verification"));
        assertEquals(expectedReason, audit.get("terminalDecision", Document.class).getString("reason"));
        assertEquals("SKIPPED", audit.get("terminalDecision", Document.class).getString("outcome"));
        assertEquals(0L, redis.opsForStream().pending(stream, group).getTotalPendingMessages());
        Document attempt = mongo.getCollection(ExtractionAttemptsRepository.COLLECTION).find(new Document("_id", job)).first();
        assertEquals(0, attempt.getInteger("attemptCount"));
        assertEquals(0L, ((Number) attempt.get("fencingToken")).longValue());
        Document persistedDocument = mongo.getCollection("documents").find(new Document("_id", document)).first();
        assertEquals(currentVersion, persistedDocument.getInteger("documentVersion"));
        assertEquals(documentStatus, persistedDocument.getString("status"));
        assertFalse(persistedDocument.containsKey("_d03LifecycleDecisionGuard"));
        assertEquals(0L, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", document)));
    }

    private PendingTerminal terminalMessage(String terminalPublicationState) {
        String suffix = UUID.randomUUID().toString();
        String tenant = "terminal-ack-" + suffix;
        String document = "terminal-document-" + suffix;
        String job = IngestionJobIds.forIdentity(document, 1);
        String group = "terminal-ack-group-" + suffix;
        String stream = DocumentContract.INGEST_STREAM;
        String payload = "{\"event\":\"" + DocumentContract.INGEST_EVENT + "\",\"eventVersion\":1,"
                + "\"tenantId\":\"" + tenant + "\",\"documentId\":\"" + document
                + "\",\"documentVersion\":1,\"jobId\":\"" + job + "\"}";
        redis.opsForStream().add(MapRecord.create(stream, Map.of("payload", "bootstrap")));
        redis.opsForStream().createGroup(stream, ReadOffset.latest(), group);
        var messageId = redis.opsForStream().add(MapRecord.create(stream, Map.of("payload", payload)));
        var records = redis.<String, String>opsForStream().read(Consumer.from(group, "terminal-ack-worker"),
                StreamReadOptions.empty().count(1), StreamOffset.create(stream, ReadOffset.lastConsumed()));
        Document source = new Document("stream", stream).append("group", group).append("messageId", messageId.getValue());
        mongo.getCollection("extraction_message_audit").insertOne(new Document("_id", source).append("namespace", "document-service")
                .append("tenantId", tenant).append("documentId", document).append("documentVersion", 1).append("jobId", job)
                .append("decision", "TERMINAL").append("verification", "VERIFIED")
                .append("terminalDecision", new Document("reason", "PDF_INVALID").append("verification", "VERIFIED")));
        mongo.getCollection(DocumentsRepository.INGESTION_INTENTS).insertOne(new Document("_id", job).append("tenantId", tenant)
                .append("documentId", document).append("documentVersion", 1)
                .append("terminalPublication", new Document("identity", "terminal-event-" + suffix)
                        .append("state", terminalPublicationState).append("reason", "PDF_INVALID")
                        .append("source", new Document("namespace", "document-service").append("stream", stream)
                                .append("group", group).append("messageId", messageId.getValue()))
                        .append("tenantId", tenant).append("documentId", document).append("documentVersion", 1)
                        .append("jobId", job).append("reservationId", "reservation-" + suffix).append("fencingToken", 1L))
                .append("deadLetterPublication", new Document("state", "CONFIRMED").append("reason", "PDF_INVALID")
                        .append("source", new Document("namespace", "document-service").append("stream", stream)
                                .append("group", group).append("messageId", messageId.getValue()))));
        assertEquals(1, redis.opsForStream().pending(stream, group).getTotalPendingMessages());
        return new PendingTerminal(stream, group, job, records.get(0));
    }

    private record PendingTerminal(String stream, String group, String job, MapRecord<String, String, String> message) { }
}
