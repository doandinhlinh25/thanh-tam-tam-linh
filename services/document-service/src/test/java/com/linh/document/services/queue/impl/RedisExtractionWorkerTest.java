package com.linh.document.services.queue.impl;

import static org.junit.jupiter.api.Assertions.*;
import java.net.URI;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.bson.Document;
import org.junit.jupiter.api.*;
import org.springframework.data.domain.Range;
import org.springframework.data.mongodb.MongoTransactionManager;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.SimpleMongoClientDatabaseFactory;
import org.springframework.data.redis.connection.lettuce.LettuceConnectionFactory;
import org.springframework.data.redis.connection.stream.MapRecord;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.transaction.support.TransactionTemplate;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.linh.document.constants.DocumentContract;
import com.linh.document.repository.ExtractionAttemptsRepository;
import com.linh.document.services.extraction.impl.ExtractionReservationService;
import com.linh.document.utils.IngestionJobIds;

/** Kiểm tra worker reservation bằng MongoDB và Redis sandbox độc lập. */
class RedisExtractionWorkerTest {
    private static SimpleMongoClientDatabaseFactory mongoFactory;
    private static MongoTemplate mongo;
    private static LettuceConnectionFactory redisFactory;
    private static StringRedisTemplate redis;
    private static RedisExtractionWorker worker;
    private static final ObjectMapper MAPPER = new ObjectMapper();

    @BeforeAll static void connect() {
        String uri = System.getenv("DOCUMENT_PAGES_TEST_MONGODB_URI");
        String port = System.getenv("P03_REDIS_PORT");
        Assumptions.assumeTrue(uri != null && port != null, "isolated MongoDB and Redis required");
        assertEquals("127.0.0.1", URI.create(uri).getHost());
        assertEquals("/d03_pages_fixture", URI.create(uri).getPath());
        mongoFactory = new SimpleMongoClientDatabaseFactory(uri);
        mongo = new MongoTemplate(mongoFactory);
        redisFactory = new LettuceConnectionFactory("127.0.0.1", Integer.parseInt(port));
        redisFactory.afterPropertiesSet();
        redis = new StringRedisTemplate(redisFactory);
        redis.afterPropertiesSet();
        worker = new RedisExtractionWorker(new ExtractionAttemptsRepository(mongo),
                new ExtractionReservationService(mongo, new TransactionTemplate(new MongoTransactionManager(mongoFactory))), MAPPER);
    }

    @AfterAll static void close() throws Exception {
        if (redisFactory != null) redisFactory.destroy();
        if (mongoFactory != null) mongoFactory.destroy();
    }

    private String fixture() {
        String id = UUID.randomUUID().toString();
        String job = IngestionJobIds.forIdentity(id, 1);
        mongo.getCollection("documents").insertOne(new Document("_id", id).append("tenantId", "t")
                .append("documentVersion", 1).append("status", "QUEUED"));
        mongo.getCollection("ingestion_jobs").insertOne(new Document("_id", job).append("tenantId", "t")
                .append("documentId", id).append("documentVersion", 1).append("status", "QUEUED"));
        mongo.getCollection("extraction_message_attempts").insertOne(new Document("_id", job).append("tenantId", "t")
                .append("documentId", id).append("documentVersion", 1).append("registration", "D03_REGISTERED")
                .append("state", "REGISTERED").append("attemptCount", 0).append("fencingToken", 0L));
        return id;
    }

    private String event(String tenant, String id, int version) throws Exception {
        return MAPPER.writeValueAsString(Map.of("event", DocumentContract.INGEST_EVENT, "eventVersion", 1,
                "tenantId", tenant, "documentId", id, "documentVersion", version,
                "jobId", IngestionJobIds.forIdentity(id, version)));
    }

    @Test void listenerReadsRedisGroupAndKeepsMessagePendingWithoutAck() throws Exception {
        String id = fixture();
        String job = IngestionJobIds.forIdentity(id, 1);
        String group = "d03-v327-" + UUID.randomUUID();
        String owner = "worker-" + UUID.randomUUID();
        String stream = DocumentContract.INGEST_STREAM;
        redis.opsForStream().add(MapRecord.create(stream, Map.of("payload", "bootstrap")));
        redis.opsForStream().createGroup(stream, org.springframework.data.redis.connection.stream.ReadOffset.latest(), group);
        var options = org.springframework.data.redis.stream.StreamMessageListenerContainer
                .StreamMessageListenerContainerOptions.builder().pollTimeout(java.time.Duration.ofMillis(100))
                .serializer(new org.springframework.data.redis.serializer.StringRedisSerializer()).build();
        var container = org.springframework.data.redis.stream.StreamMessageListenerContainer.create(redisFactory, options);
        var listener = new RedisExtractionStreamListener(worker, group, owner);
        CountDownLatch delivered = new CountDownLatch(1);
        var failure = new java.util.concurrent.atomic.AtomicReference<Throwable>();
        container.receive(org.springframework.data.redis.connection.stream.Consumer.from(group, owner),
                org.springframework.data.redis.connection.stream.StreamOffset.create(stream,
                        org.springframework.data.redis.connection.stream.ReadOffset.lastConsumed()), message -> {
                    try { listener.onMessage(message); }
                    catch (Throwable error) { failure.set(error); }
                    finally { delivered.countDown(); }
                });
        try {
            container.start();
            var idWritten = redis.opsForStream().add(MapRecord.create(stream, Map.of("payload", event("t", id, 1))));
            assertTrue(delivered.await(20, TimeUnit.SECONDS));
            assertNull(failure.get());
            Document ledger = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first();
            assertEquals(1, ledger.getInteger("attemptCount"));
            assertEquals(idWritten.getValue(), ledger.get("reservationSource", Document.class).getString("messageId"));
            assertEquals(group, ledger.get("reservationSource", Document.class).getString("group"));
            assertEquals(1, redis.opsForStream().pending(stream, group).getTotalPendingMessages());
        } finally { container.stop(); }
    }

    @Test void concurrentDuplicateStreamEntriesGrantOnlyOneReservation() throws Exception {
        String id = fixture();
        String job = IngestionJobIds.forIdentity(id, 1);
        String payload = event("t", id, 1);
        String stream = DocumentContract.INGEST_STREAM;
        var firstId = redis.opsForStream().add(MapRecord.create(stream, Map.of("payload", payload)));
        var secondId = redis.opsForStream().add(MapRecord.create(stream, Map.of("payload", payload)));
        assertNotNull(firstId);
        assertNotNull(secondId);
        var entries = redis.opsForStream().range(stream, Range.closed(firstId.getValue(), secondId.getValue()));
        assertNotNull(entries);
        assertEquals(2, entries.size());
        assertNotEquals(entries.get(0).getId(), entries.get(1).getId());
        CountDownLatch ready = new CountDownLatch(2);
        CountDownLatch start = new CountDownLatch(1);
        try (var pool = Executors.newFixedThreadPool(2)) {
            var a = pool.submit(() -> { ready.countDown(); start.await(); return worker.reserveMessage(
                    DocumentContract.INGEST_STREAM, "sandbox-group", entries.get(0).getId().getValue(),
                    entries.get(0).getValue().get("payload").toString(), "a", "a-" + id); });
            var b = pool.submit(() -> { ready.countDown(); start.await(); return worker.reserveMessage(
                    DocumentContract.INGEST_STREAM, "sandbox-group", entries.get(1).getId().getValue(),
                    entries.get(1).getValue().get("payload").toString(), "b", "b-" + id); });
            assertTrue(ready.await(10, TimeUnit.SECONDS));
            start.countDown();
            assertNotEquals(a.get(30, TimeUnit.SECONDS).isPresent(), b.get(30, TimeUnit.SECONDS).isPresent());
        }
        Document ledger = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first();
        assertEquals(1, ledger.getInteger("attemptCount"));
        assertEquals(1L, ledger.getLong("fencingToken"));
        Document source = ledger.get("reservationSource", Document.class);
        assertNotNull(source);
        assertEquals(DocumentContract.INGEST_STREAM, source.getString("stream"));
        assertEquals("sandbox-group", source.getString("group"));
        assertTrue(java.util.Set.of(firstId.getValue(), secondId.getValue()).contains(source.getString("messageId")));
        assertEquals(source, ledger.getList("reservationHistory", Document.class).get(0).get("source", Document.class));
        assertEquals(1, mongo.getCollection("ingestion_jobs").countDocuments(new Document("_id", job)));
        assertEquals(1, mongo.getCollection("extraction_message_attempts").countDocuments(new Document("_id", job)));
        assertEquals(0, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", id)));
    }

    @Test void legacyAndTerminalMessagesCannotCreateReservation() throws Exception {
        String legacy = UUID.randomUUID().toString();
        assertTrue(worker.reserveMessage(DocumentContract.INGEST_STREAM, "g", "1-0", event("t", legacy, 1),
                "worker", "legacy-token").isEmpty());
        assertEquals(0, mongo.getCollection("extraction_message_attempts")
                .countDocuments(new Document("_id", IngestionJobIds.forIdentity(legacy, 1))));
        String id = fixture();
        String job = IngestionJobIds.forIdentity(id, 1);
        mongo.getCollection("extraction_message_attempts").updateOne(new Document("_id", job),
                new Document("$set", new Document("state", "EXTRACTED").append("attemptCount", 2).append("fencingToken", 2L)));
        mongo.getCollection("extracted_pages").insertOne(new Document("_id", "terminal-" + id)
                .append("tenantId", "t").append("documentId", id).append("documentVersion", 1)
                .append("pageNumber", 1).append("text", "preserved"));
        assertTrue(worker.reserveMessage(DocumentContract.INGEST_STREAM, "g", "2-0", event("t", id, 1),
                "worker", "terminal-token").isEmpty());
        Document ledger = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first();
        assertEquals(2, ledger.getInteger("attemptCount"));
        assertEquals(2L, ledger.getLong("fencingToken"));
        assertEquals("preserved", mongo.getCollection("extracted_pages").find(new Document("_id", "terminal-" + id))
                .first().getString("text"));
        String validId = fixture();
        assertTrue(worker.reserveMessage(DocumentContract.INGEST_STREAM, "g", "2-1", event("t", validId, 1),
                "worker", "valid-" + validId).isPresent());
    }

    @Test void takeoverPreventsOldWorkerFromCommittingPages() throws Exception {
        String id = fixture();
        String job = IngestionJobIds.forIdentity(id, 1);
        String payload = event("t", id, 1);
        assertTrue(worker.reserveMessage(DocumentContract.INGEST_STREAM, "g", "5-0", payload, "old", "old-" + id).isPresent());
        mongo.getCollection("extraction_message_attempts").updateOne(new Document("_id", job),
                new Document("$set", new Document("leaseUntil", new java.util.Date(0))
                        .append("nextEligibleAt", new java.util.Date(0))));
        assertTrue(worker.reserveMessage(DocumentContract.INGEST_STREAM, "g", "6-0", payload, "new", "new-" + id).isPresent());
        var pages = new com.linh.document.repository.ExtractedPagesRepository(mongo);
        pages.initializeIndexes();
        var commit = new com.linh.document.services.extraction.impl.ExtractionCommitService(mongo,
                new TransactionTemplate(new MongoTransactionManager(mongoFactory)), pages);
        assertThrows(IllegalStateException.class, () -> commit.commit("t", id, 1, job, "old-" + id,
                "old", 1, java.util.List.of(new com.linh.document.services.extraction.ExtractedPage(1, "stale"))));
        Document ledger = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first();
        assertEquals("new", ledger.getString("ownerId"));
        assertEquals(2, ledger.getInteger("attemptCount"));
        assertEquals(2L, ledger.getLong("fencingToken"));
        assertEquals(0, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", id)));
    }

    @Test void missingFutureStaleAndDeletedNeverReserve() throws Exception {
        String id = fixture();
        String job = IngestionJobIds.forIdentity(id, 1);
        assertTrue(worker.reserveMessage(DocumentContract.INGEST_STREAM, "g", "7-0", event("t", id, 2),
                "worker", "future").isEmpty());
        mongo.getCollection("documents").updateOne(new Document("_id", id),
                new Document("$set", new Document("documentVersion", 2)));
        assertThrows(IllegalStateException.class, () -> worker.reserveMessage(DocumentContract.INGEST_STREAM,
                "g", "8-0", event("t", id, 1), "worker", "stale"));
        mongo.getCollection("documents").updateOne(new Document("_id", id),
                new Document("$set", new Document("documentVersion", 1).append("status", "DELETED")));
        assertThrows(IllegalStateException.class, () -> worker.reserveMessage(DocumentContract.INGEST_STREAM,
                "g", "9-0", event("t", id, 1), "worker", "deleted"));
        mongo.getCollection("documents").deleteOne(new Document("_id", id));
        assertThrows(IllegalStateException.class, () -> worker.reserveMessage(DocumentContract.INGEST_STREAM,
                "g", "10-0", event("t", id, 1), "worker", "missing"));
        Document ledger = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first();
        assertEquals("REGISTERED", ledger.getString("state"));
        assertEquals(0, ledger.getInteger("attemptCount"));
        assertEquals(0L, ledger.getLong("fencingToken"));
        assertEquals(0, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", id)));
    }

    @Test void wrongTenantAndDeletingLifecycleNeverReserve() throws Exception {
        String id = fixture();
        String job = IngestionJobIds.forIdentity(id, 1);
        assertTrue(worker.reserveMessage(DocumentContract.INGEST_STREAM, "g", "3-0", event("other", id, 1),
                "worker", "wrong-tenant").isEmpty());
        mongo.getCollection("documents").updateOne(new Document("_id", id),
                new Document("$set", new Document("status", "DELETING")));
        assertThrows(IllegalStateException.class, () -> worker.reserveMessage(DocumentContract.INGEST_STREAM, "g", "4-0",
                event("t", id, 1), "worker", "deleting"));
        Document ledger = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first();
        assertEquals(0, ledger.getInteger("attemptCount"));
        assertEquals(0L, ledger.getLong("fencingToken"));
    }
}
