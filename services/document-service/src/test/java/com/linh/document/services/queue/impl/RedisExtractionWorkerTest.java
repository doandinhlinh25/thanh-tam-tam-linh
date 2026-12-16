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
import com.linh.document.entity.Documents;
import com.linh.document.repository.DocumentsRepository;
import com.linh.document.repository.ExtractionAttemptsRepository;
import com.linh.document.services.extraction.impl.ExtractionReservationService;
import com.linh.document.utils.IngestionJobIds;

/** Kiểm tra worker reservation bằng MongoDB và Redis sandbox độc lập. */
class RedisExtractionWorkerTest {
    private String pendingRecord(String group, String owner, String payload) {
        String stream = DocumentContract.INGEST_STREAM;
        redis.opsForStream().add(MapRecord.create(stream, Map.of("payload", "bootstrap")));
        redis.opsForStream().createGroup(stream, org.springframework.data.redis.connection.stream.ReadOffset.latest(), group);
        String message = redis.opsForStream().add(MapRecord.create(stream, Map.of("payload", payload))).getValue();
        var delivered = redis.<String, String>opsForStream().read(
                org.springframework.data.redis.connection.stream.Consumer.from(group, owner),
                org.springframework.data.redis.connection.stream.StreamReadOptions.empty().count(1),
                org.springframework.data.redis.connection.stream.StreamOffset.create(stream,
                        org.springframework.data.redis.connection.stream.ReadOffset.lastConsumed()));
        assertNotNull(delivered);
        assertEquals(message, delivered.get(0).getId().getValue());
        return message;
    }

    @Test void pendingRecoveryReclaimsOnlyExpiredUnpreparedReservation() throws Exception {
        String id = fixture();
        String job = IngestionJobIds.forIdentity(id, 1);
        String group = "expired-" + UUID.randomUUID();
        String owner = "owner-" + UUID.randomUUID();
        String stream = DocumentContract.INGEST_STREAM;
        String payload = event("t", id, 1);
        String message = pendingRecord(group, owner, payload);
        String reservation = worker.reservationIdentity(stream, group, message, payload, owner);
        assertTrue(worker.reserveMessage(stream, group, message, payload, owner, reservation).isPresent());
        var recovery = new PendingExtractionRecovery(redis, mongo, worker, null, group, owner, 1000, 1000, 10);
        Thread.sleep(1100L);
        recovery.scan();
        assertEquals(1, mongo.getCollection(ExtractionAttemptsRepository.COLLECTION)
                .find(new Document("_id", job)).first().getInteger("attemptCount"));
        var expired = new java.util.Date(0);
        mongo.getCollection(ExtractionAttemptsRepository.COLLECTION).updateOne(new Document("_id", job),
                new Document("$set", new Document("leaseUntil", expired).append("nextEligibleAt", expired)));
        Thread.sleep(1100L);
        recovery.scan();
        Document ledger = mongo.getCollection(ExtractionAttemptsRepository.COLLECTION).find(new Document("_id", job)).first();
        assertEquals(2, ledger.getInteger("attemptCount"));
        assertEquals(2L, ledger.getLong("fencingToken"));
        assertNotEquals(reservation, ledger.getString("reservationId"));
        assertEquals(1, redis.opsForStream().pending(stream, group).getTotalPendingMessages());
        assertEquals(0, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", id)));
    }

    @Test void expiredUnpreparedDecisionFencesOnceAndPreservesBudget() throws Exception {
        String id = fixture();
        String job = IngestionJobIds.forIdentity(id, 1);
        String group = "fence-expired-" + UUID.randomUUID();
        String owner = "owner-" + UUID.randomUUID();
        String stream = DocumentContract.INGEST_STREAM;
        String payload = event("t", id, 1);
        String message = pendingRecord(group, owner, payload);
        String reservation = worker.reservationIdentity(stream, group, message, payload, owner);
        Document active = worker.reserveMessage(stream, group, message, payload, owner, reservation).orElseThrow();
        var service = new ExtractionReservationService(mongo, new TransactionTemplate(new MongoTransactionManager(mongoFactory)));
        assertFalse(service.recoverExpiredUnprepared(active), "A live lease cannot be fenced");
        mongo.getCollection(ExtractionAttemptsRepository.COLLECTION).updateOne(new Document("_id", job),
                new Document("$set", new Document("leaseUntil", new java.util.Date(0)).append("nextEligibleAt", new java.util.Date(0))));
        assertTrue(service.recoverExpiredUnprepared(active));
        assertFalse(service.recoverExpiredUnprepared(active), "A stale worker cannot decide twice");
        Document ledger = mongo.getCollection(ExtractionAttemptsRepository.COLLECTION).find(new Document("_id", job)).first();
        assertEquals("RETRY_WAIT", ledger.getString("state"));
        assertEquals("WORKER_LEASE_EXPIRED", ledger.getString("retryFailureReason"));
        assertEquals(1, ledger.getInteger("attemptCount"));
        assertEquals(1L, ledger.getLong("fencingToken"));
        assertNotEquals(ExtractionReservationService.ReservationResolution.CURRENT,
                service.reconcile("t", id, 1, job, owner, reservation));
        assertEquals(1, redis.opsForStream().pending(stream, group).getTotalPendingMessages());
        assertEquals(0, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", id)));
    }

    @Test void pendingRecoveryRetriesInitialDeliveryAfterDocumentBecomesQueued() throws Exception {
        String id = fixture();
        String job = IngestionJobIds.forIdentity(id, 1);
        String group = "initial-race-" + UUID.randomUUID();
        String owner = "owner-" + UUID.randomUUID();
        String stream = DocumentContract.INGEST_STREAM;
        String payload = event("t", id, 1);
        mongo.getCollection("documents").updateOne(new Document("_id", id), new Document("$set", new Document("status", "UPLOADED")));
        mongo.getCollection("ingestion_jobs").updateOne(new Document("_id", job), new Document("$set", new Document("status", "UPLOADED")));
        String message = pendingRecord(group, owner, payload);
        String reservation = worker.reservationIdentity(stream, group, message, payload, owner);
        assertThrows(IllegalStateException.class, () -> worker.reserveMessage(stream, group, message, payload, owner, reservation));
        assertEquals(0, mongo.getCollection(ExtractionAttemptsRepository.COLLECTION)
                .find(new Document("_id", job)).first().getInteger("attemptCount"));
        var recovery = new PendingExtractionRecovery(redis, mongo, worker, null, group, owner, 1000, 1000, 10);
        Thread.sleep(1100L);
        recovery.scan();
        assertEquals(0, mongo.getCollection(ExtractionAttemptsRepository.COLLECTION)
                .find(new Document("_id", job)).first().getInteger("attemptCount"));
        mongo.getCollection("documents").updateOne(new Document("_id", id), new Document("$set", new Document("status", "QUEUED")));
        mongo.getCollection("ingestion_jobs").updateOne(new Document("_id", job), new Document("$set", new Document("status", "QUEUED")));
        Thread.sleep(1100L);
        recovery.scan();
        assertEquals(1, mongo.getCollection(ExtractionAttemptsRepository.COLLECTION)
                .find(new Document("_id", job)).first().getInteger("attemptCount"));
        assertEquals(1, redis.opsForStream().pending(stream, group).getTotalPendingMessages());
        assertEquals(0, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", id)));
    }

    @org.junit.jupiter.api.BeforeAll
    static void startNativeMinio() throws Exception {
        NativeMinioFixture.start();
    }

    @org.junit.jupiter.api.AfterAll
    static void stopNativeMinio() throws Exception {
        NativeMinioFixture.stop();
    }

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
                new ExtractionReservationService(mongo, new TransactionTemplate(new MongoTransactionManager(mongoFactory))), MAPPER,
                new com.linh.document.repository.ExtractionMessageAuditRepository(mongo));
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

    @Test void listenerReservesThePreparedAttemptIdentityWithoutAck() throws Exception {
        String id = fixture();
        String job = IngestionJobIds.forIdentity(id, 1);
        String attempt = "prepared-" + id;
        String group = "prepared-group-" + UUID.randomUUID();
        String owner = "worker-" + UUID.randomUUID();
        String stream = DocumentContract.INGEST_STREAM;
        mongo.getCollection("documents").updateOne(new Document("_id", id), new Document("$set", new Document("status", "FAILED")));
        mongo.getCollection("ingestion_jobs").updateOne(new Document("_id", job), new Document("$set", new Document("status", "FAILED")));
        mongo.getCollection("extraction_publication_intents").insertOne(new Document("_id", job).append("tenantId", "t")
                .append("documentId", id).append("documentVersion", 1).append("state", "CONFIRMED"));
        var prepared = new com.linh.document.services.extraction.impl.PreparedAttemptService(mongo,
                new TransactionTemplate(new MongoTransactionManager(mongoFactory)));
        assertTrue(prepared.prepare("t", id, 1, job, attempt, "actor", "key"));
        mongo.getCollection("documents").updateOne(new Document("_id", id), new Document("$set", new Document("status", "QUEUED")));
        mongo.getCollection("ingestion_jobs").updateOne(new Document("_id", job), new Document("$set", new Document("status", "QUEUED")));
        // Explicit fixture confirmation; this listener test does not exercise the Redis publisher.
        mongo.getCollection("extraction_publication_intents").updateOne(new Document("_id", job),
                new Document("$set", new Document("retryPublicationState", "CONFIRMED").append("retryPublicationId", attempt)));
        String payload = MAPPER.writeValueAsString(Map.of("event", DocumentContract.INGEST_EVENT, "eventVersion", 2,
                "tenantId", "t", "documentId", id, "documentVersion", 1, "jobId", job, "attemptId", attempt));
        redis.opsForStream().add(MapRecord.create(stream, Map.of("payload", "bootstrap")));
        redis.opsForStream().createGroup(stream, org.springframework.data.redis.connection.stream.ReadOffset.latest(), group);
        var executor = Executors.newSingleThreadExecutor();
        var failure = new java.util.concurrent.atomic.AtomicReference<Throwable>();
        var options = org.springframework.data.redis.stream.StreamMessageListenerContainer
                .StreamMessageListenerContainerOptions.builder().pollTimeout(java.time.Duration.ofMillis(100))
                .executor(executor).errorHandler(error -> failure.compareAndSet(null, error))
                .serializer(new org.springframework.data.redis.serializer.StringRedisSerializer()).build();
        var container = org.springframework.data.redis.stream.StreamMessageListenerContainer.create(redisFactory, options);
        var listener = new RedisExtractionStreamListener(worker, group, owner);
        CountDownLatch delivered = new CountDownLatch(1);
        container.receive(org.springframework.data.redis.connection.stream.Consumer.from(group, owner),
                org.springframework.data.redis.connection.stream.StreamOffset.create(stream,
                        org.springframework.data.redis.connection.stream.ReadOffset.lastConsumed()), message -> {
                    if (!payload.equals(message.getValue().get("payload"))) return;
                    try { listener.onMessage(message); }
                    catch (Throwable error) { failure.set(error); }
                    finally { delivered.countDown(); }
                });
        try {
            container.start();
            redis.opsForStream().add(MapRecord.create(stream, Map.of("payload", payload)));
            assertTrue(delivered.await(20, TimeUnit.SECONDS));
            assertNull(failure.get());
            Document ledger = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first();
            assertEquals(attempt, ledger.getString("reservationId"));
            assertEquals(1, ledger.getInteger("attemptCount"));
            assertEquals(1L, ledger.getLong("fencingToken"));
            assertEquals("PROCESSING", mongo.getCollection("ingestion_attempts").find(new Document("_id", attempt)).first().getString("status"));
            assertEquals(1, redis.opsForStream().pending(stream, group).getTotalPendingMessages());
        } finally {
            container.stop();
            executor.shutdown();
            assertTrue(executor.awaitTermination(10, TimeUnit.SECONDS), "listener task did not stop");
        }
        assertNull(failure.get(), "listener reported an error before shutdown completed");
        String nextId = fixture();
        String nextJob = IngestionJobIds.forIdentity(nextId, 1);
        String nextOwner = owner;
        var restartedExecutor = Executors.newFixedThreadPool(2);
        var restartedOptions = org.springframework.data.redis.stream.StreamMessageListenerContainer
                .StreamMessageListenerContainerOptions.builder().pollTimeout(java.time.Duration.ofMillis(100))
                .executor(restartedExecutor).errorHandler(error -> failure.compareAndSet(null, error))
                .serializer(new org.springframework.data.redis.serializer.StringRedisSerializer()).build();
        var restarted = org.springframework.data.redis.stream.StreamMessageListenerContainer.create(redisFactory, restartedOptions);
        var restartedListener = new RedisExtractionStreamListener(worker, group, nextOwner);
        String nextPayload = event("t", nextId, 1);
        CountDownLatch nextDelivered = new CountDownLatch(1);
        CountDownLatch pendingRedelivered = new CountDownLatch(1);
        restarted.receive(org.springframework.data.redis.connection.stream.Consumer.from(group, nextOwner),
                org.springframework.data.redis.connection.stream.StreamOffset.create(stream,
                        org.springframework.data.redis.connection.stream.ReadOffset.lastConsumed()), message -> {
                    if (!nextPayload.equals(message.getValue().get("payload"))) return;
                    try { restartedListener.onMessage(message); }
                    catch (Throwable error) { failure.compareAndSet(null, error); }
                    finally { nextDelivered.countDown(); }
                });
        restarted.receive(org.springframework.data.redis.connection.stream.Consumer.from(group, nextOwner),
                org.springframework.data.redis.connection.stream.StreamOffset.create(stream,
                        org.springframework.data.redis.connection.stream.ReadOffset.from("0-0")), message -> {
                    if (!payload.equals(message.getValue().get("payload"))) return;
                    try { restartedListener.onMessage(message); }
                    catch (Throwable error) { failure.compareAndSet(null, error); }
                    finally { pendingRedelivered.countDown(); }
                });
        try {
            restarted.start();
            assertTrue(pendingRedelivered.await(20, TimeUnit.SECONDS));
            assertNull(failure.get());
            assertEquals(1, mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first().getInteger("attemptCount"));
            assertEquals(1, redis.opsForStream().pending(stream, group).getTotalPendingMessages());
            redis.opsForStream().add(MapRecord.create(stream, Map.of("payload", nextPayload)));
            assertTrue(nextDelivered.await(20, TimeUnit.SECONDS));
            assertNull(failure.get());
            assertEquals(1, mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first().getInteger("attemptCount"));
            assertEquals(1, mongo.getCollection("extraction_message_attempts").find(new Document("_id", nextJob)).first().getInteger("attemptCount"));
            assertEquals(2, redis.opsForStream().pending(stream, group).getTotalPendingMessages());
        } finally {
            restarted.stop();
            restartedExecutor.shutdown();
            assertTrue(restartedExecutor.awaitTermination(10, TimeUnit.SECONDS), "restarted listener task did not stop");
        }
        assertNull(failure.get(), "restarted listener reported an error before shutdown completed");
    }

    @Test void unpreparedVersionTwoCannotReserve() throws Exception {
        String id = fixture();
        String job = IngestionJobIds.forIdentity(id, 1);
        String attempt = "forged-" + id;
        String payload = MAPPER.writeValueAsString(Map.of("event", DocumentContract.INGEST_EVENT, "eventVersion", 2,
                "tenantId", "t", "documentId", id, "documentVersion", 1, "jobId", job, "attemptId", attempt));
        assertTrue(worker.reserveMessage(DocumentContract.INGEST_STREAM, "g-" + id, "1-0", payload, "worker", attempt).isEmpty());
        Document ledger = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first();
        assertEquals(0, ledger.getInteger("attemptCount"));
        assertEquals(0L, ledger.getLong("fencingToken"));
        assertEquals(0, mongo.getCollection("ingestion_attempts").countDocuments(new Document("jobId", job)));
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

    @Test void listenerExtractsSyntheticPdfFromIsolatedS3AndDoesNotRepeat() throws Exception {
        String endpoint = NativeMinioFixture.endpoint();
        String access = NativeMinioFixture.access();
        String secret = NativeMinioFixture.secret();
        Assumptions.assumeTrue(endpoint != null && access != null && secret != null, "dedicated S3 fixture required");
        assertEquals("127.0.0.1", URI.create(endpoint).getHost());
        var s3 = software.amazon.awssdk.services.s3.S3Client.builder().endpointOverride(URI.create(endpoint))
                .region(software.amazon.awssdk.regions.Region.US_EAST_1)
                .credentialsProvider(software.amazon.awssdk.auth.credentials.StaticCredentialsProvider.create(
                        software.amazon.awssdk.auth.credentials.AwsBasicCredentials.create(access, secret)))
                .serviceConfiguration(software.amazon.awssdk.services.s3.S3Configuration.builder().pathStyleAccessEnabled(true).build()).build();
        String bucket = "d03-v329-" + UUID.randomUUID().toString().replace("-", "");
        s3.createBucket(software.amazon.awssdk.services.s3.model.CreateBucketRequest.builder().bucket(bucket).build());
        var bytes = new java.io.ByteArrayOutputStream();
        try (var pdf = new org.apache.pdfbox.pdmodel.PDDocument()) {
            var page = new org.apache.pdfbox.pdmodel.PDPage();
            pdf.addPage(page);
            try (var content = new org.apache.pdfbox.pdmodel.PDPageContentStream(pdf, page)) {
                content.beginText();
                content.setFont(new org.apache.pdfbox.pdmodel.font.PDType1Font(
                        org.apache.pdfbox.pdmodel.font.Standard14Fonts.FontName.HELVETICA), 12);
                content.newLineAtOffset(40, 700);
                content.showText("Synthetic D03 extraction");
                content.endText();
            }
            pdf.save(bytes);
        }
        byte[] pdf = bytes.toByteArray();
        var transactionConfig = new com.linh.document.configuration.MongoPersistenceConfiguration();
        var transactions = transactionConfig.documentTransactions(transactionConfig.documentTransactionManager(mongoFactory));
        var documents = new com.linh.document.repository.DocumentsRepository(mongo, transactions);
        var pages = new com.linh.document.repository.ExtractedPagesRepository(mongo);
        pages.initializeIndexes();
        var reservations = new ExtractionReservationService(mongo, transactions);
        var queueWorker = new RedisExtractionWorker(new ExtractionAttemptsRepository(mongo), reservations, MAPPER,
                new com.linh.document.repository.ExtractionMessageAuditRepository(mongo));
        var storage = org.mockito.Mockito.spy(new com.linh.document.services.storage.impl.S3DocumentObjectStoreImpl(s3, bucket));
        var processor = new com.linh.document.services.extraction.impl.DocumentExtractionProcessor(documents, reservations,
                storage, new com.linh.document.services.extraction.impl.PdfBoxTextExtractor(),
                new com.linh.document.services.extraction.impl.ExtractionCommitService(mongo, transactions, pages), 1048576,
                new com.linh.document.repository.ExtractionMessageAuditRepository(mongo));
        String id = UUID.randomUUID().toString();
        String tenant = "tenant-" + UUID.randomUUID();
        String key = tenant + "/" + id + "/1.pdf";
        String digest = java.util.HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(pdf));
        var record = new com.linh.document.entity.Documents(id, tenant, "course", "user", "key", "synthetic.pdf", pdf.length,
                digest, key, "COURSE", "UPLOADED", 1, null, null, null, null);
        try {
            storage.put(key, pdf);
            var saved = documents.createIfAbsent(record);
            documents.markQueued(saved);
            String job = IngestionJobIds.forIdentity(id, 1);
            org.mockito.Mockito.doAnswer(invocation -> {
                Document observed = mongo.getCollection("extraction_message_attempts")
                        .find(new Document("_id", job)).first();
                assertEquals("PROCESSING", observed.getString("state"));
                assertEquals(1, observed.getInteger("attemptCount"));
                assertEquals(1L, observed.getLong("fencingToken"));
                assertNotNull(observed.get("reservationSource"));
                return invocation.callRealMethod();
            }).when(storage).get(org.mockito.ArgumentMatchers.anyString(), org.mockito.ArgumentMatchers.anyLong(),
                    org.mockito.ArgumentMatchers.anyLong());
            String group = "d03-v329-" + UUID.randomUUID();
            String owner = "worker-" + UUID.randomUUID();
            String stream = DocumentContract.INGEST_STREAM;
            redis.opsForStream().add(MapRecord.create(stream, Map.of("payload", "bootstrap")));
            redis.opsForStream().createGroup(stream, org.springframework.data.redis.connection.stream.ReadOffset.latest(), group);
            var options = org.springframework.data.redis.stream.StreamMessageListenerContainer
                    .StreamMessageListenerContainerOptions.builder().pollTimeout(java.time.Duration.ofMillis(100))
                    .serializer(new org.springframework.data.redis.serializer.StringRedisSerializer()).build();
            var container = org.springframework.data.redis.stream.StreamMessageListenerContainer.create(redisFactory, options);
            var listener = new RedisExtractionStreamListener(queueWorker, processor, group, owner);
            CountDownLatch delivered = new CountDownLatch(3);
            var failure = new java.util.concurrent.atomic.AtomicReference<Throwable>();
            container.receive(org.springframework.data.redis.connection.stream.Consumer.from(group, owner),
                    org.springframework.data.redis.connection.stream.StreamOffset.create(stream,
                            org.springframework.data.redis.connection.stream.ReadOffset.lastConsumed()), message -> {
                        try { listener.onMessage(message); } catch (Throwable error) { failure.compareAndSet(null, error); }
                        finally { delivered.countDown(); }
                    });
            try {
                container.start();
                String payload = event(tenant, id, 1);
                redis.opsForStream().add(MapRecord.create(stream, Map.of("payload", payload)));
                redis.opsForStream().add(MapRecord.create(stream, Map.of("payload", payload)));
                redis.opsForStream().add(MapRecord.create(stream, Map.of("payload", event("other-tenant", id, 1))));
                assertTrue(delivered.await(30, TimeUnit.SECONDS));
                assertNull(failure.get());
                Document ledger = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first();
                Document doc = mongo.getCollection("documents").find(new Document("_id", id)).first();
                Document storedPage = mongo.getCollection("extracted_pages").find(new Document("documentId", id)).first();
                assertEquals("EXTRACTED", ledger.getString("state"));
                Document audit = mongo.getCollection("extraction_message_audit")
                        .find(new Document("_id", ledger.get("reservationSource", Document.class))).first();
                assertNotNull(audit);
                assertEquals("EXTRACTION_COMMITTED", audit.getString("decision"));
                assertEquals(tenant, audit.getString("tenantId"));
                assertEquals(job, audit.getString("jobId"));
                assertEquals(1, mongo.getCollection("extraction_message_audit").countDocuments(
                        new Document("jobId", job).append("decision", "EXTRACTION_COMMITTED")));
                assertEquals(2, mongo.getCollection("extraction_message_audit").countDocuments(
                        new Document("jobId", job).append("decision", "OBSERVED")));
                assertEquals(1, ledger.getInteger("attemptCount"));
                assertEquals(1L, ledger.getLong("fencingToken"));
                assertEquals("PROCESSING", doc.getString("status"));
                assertEquals("PROCESSING", mongo.getCollection("ingestion_jobs")
                        .find(new Document("_id", job)).first().getString("status"));
                assertEquals(1, doc.getInteger("pageCount"));
                assertEquals(tenant, storedPage.getString("tenantId"));
                assertEquals(1, storedPage.getInteger("documentVersion"));
                assertEquals(1, storedPage.getInteger("pageNumber"));
                assertEquals("Synthetic D03 extraction", storedPage.getString("extractedText"));
                assertEquals(1, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", id)));
                org.mockito.Mockito.verify(storage, org.mockito.Mockito.times(1)).get(key, pdf.length, 1048576);
                assertEquals(3, redis.opsForStream().pending(stream, group).getTotalPendingMessages());
            } finally { container.stop(); }
        } finally { s3.close(); }
    }

    @Test void missingS3ObjectCanRecoverSameReservationWithoutSpendingAttempt() throws Exception {
        String endpoint = NativeMinioFixture.endpoint();
        String access = NativeMinioFixture.access();
        String secret = NativeMinioFixture.secret();
        Assumptions.assumeTrue(endpoint != null && access != null && secret != null, "dedicated S3 fixture required");
        assertEquals("127.0.0.1", URI.create(endpoint).getHost());
        var s3 = software.amazon.awssdk.services.s3.S3Client.builder().endpointOverride(URI.create(endpoint))
                .region(software.amazon.awssdk.regions.Region.US_EAST_1)
                .credentialsProvider(software.amazon.awssdk.auth.credentials.StaticCredentialsProvider.create(
                        software.amazon.awssdk.auth.credentials.AwsBasicCredentials.create(access, secret)))
                .serviceConfiguration(software.amazon.awssdk.services.s3.S3Configuration.builder().pathStyleAccessEnabled(true).build()).build();
        String bucket = "d03-c02-" + UUID.randomUUID().toString().replace("-", "");
        s3.createBucket(software.amazon.awssdk.services.s3.model.CreateBucketRequest.builder().bucket(bucket).build());
        var bytes = new java.io.ByteArrayOutputStream();
        try (var pdf = new org.apache.pdfbox.pdmodel.PDDocument()) {
            var page = new org.apache.pdfbox.pdmodel.PDPage();
            pdf.addPage(page);
            try (var content = new org.apache.pdfbox.pdmodel.PDPageContentStream(pdf, page)) {
                content.beginText();
                content.setFont(new org.apache.pdfbox.pdmodel.font.PDType1Font(
                        org.apache.pdfbox.pdmodel.font.Standard14Fonts.FontName.HELVETICA), 12);
                content.newLineAtOffset(40, 700);
                content.showText("Recovery synthetic PDF");
                content.endText();
            }
            pdf.save(bytes);
        }
        byte[] pdf = bytes.toByteArray();
        var config = new com.linh.document.configuration.MongoPersistenceConfiguration();
        var transactions = config.documentTransactions(config.documentTransactionManager(mongoFactory));
        var documents = new com.linh.document.repository.DocumentsRepository(mongo, transactions);
        var pages = new com.linh.document.repository.ExtractedPagesRepository(mongo);
        pages.initializeIndexes();
        var reservations = new ExtractionReservationService(mongo, transactions);
        var audits = new com.linh.document.repository.ExtractionMessageAuditRepository(mongo);
        var actualWorker = new RedisExtractionWorker(new ExtractionAttemptsRepository(mongo), reservations, MAPPER, audits);
        var storage = org.mockito.Mockito.spy(new com.linh.document.services.storage.impl.S3DocumentObjectStoreImpl(s3, bucket));
        var processor = new com.linh.document.services.extraction.impl.DocumentExtractionProcessor(documents, reservations,
                storage, new com.linh.document.services.extraction.impl.PdfBoxTextExtractor(),
                new com.linh.document.services.extraction.impl.ExtractionCommitService(mongo, transactions, pages), 1048576, audits);
        String id = UUID.randomUUID().toString();
        String tenant = "tenant-" + UUID.randomUUID();
        String group = "recovery-" + UUID.randomUUID();
        String key = tenant + "/" + id + "/1.pdf";
        String checksum = java.util.HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(pdf));
        var input = new com.linh.document.entity.Documents(id, tenant, "course", "user", "key", "synthetic.pdf", pdf.length,
                checksum, key, "COURSE", "UPLOADED", 1, null, null, null, null);
        try {
            var saved = documents.createIfAbsent(input);
            documents.markQueued(saved);
            String job = IngestionJobIds.forIdentity(id, 1);
            Document reservation = actualWorker.reserveMessage(DocumentContract.INGEST_STREAM, group, "1-0",
                    event(tenant, id, 1), "worker", "r-" + id).orElseThrow();
            assertThrows(RuntimeException.class, () -> processor.process(reservation));
            Document source = reservation.get("reservationSource", Document.class);
            Document audit = mongo.getCollection("extraction_message_audit").find(new Document("_id", source)).first();
            assertEquals("OBSERVED", audit.getString("decision"));
            assertTrue(audit.getList("unresolvedReasons", String.class).contains("STORAGE_UNRESOLVED"));
            assertEquals(0, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", id)));
            assertEquals(1, mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first().getInteger("attemptCount"));
            assertEquals(com.linh.document.services.extraction.impl.DocumentExtractionProcessor.RecoveryState.CURRENT_OUTCOME_UNKNOWN,
                    processor.reconcile(reservation));
            storage.put(key, pdf);
            assertTrue(processor.process(reservation));
            assertEquals(com.linh.document.services.extraction.impl.DocumentExtractionProcessor.RecoveryState.COMMITTED,
                    processor.reconcile(reservation));
            org.mockito.Mockito.verify(storage, org.mockito.Mockito.times(2)).get(key, pdf.length, 1048576);
            audit = mongo.getCollection("extraction_message_audit").find(new Document("_id", source)).first();
            assertEquals("EXTRACTION_COMMITTED", audit.getString("decision"));
            assertTrue(audit.getList("unresolvedReasons", String.class).contains("STORAGE_UNRESOLVED"));
            Document ledger = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first();
            assertEquals(1, ledger.getInteger("attemptCount"));
            assertEquals(1L, ledger.getLong("fencingToken"));
            assertEquals("EXTRACTED", ledger.getString("state"));
            assertEquals(1, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", id)));
            assertEquals("PROCESSING", mongo.getCollection("documents").find(new Document("_id", id)).first().getString("status"));
            mongo.getCollection("documents").updateOne(new Document("_id", id), new Document("$set", new Document("status", "DELETING")));
            assertEquals(com.linh.document.services.extraction.impl.DocumentExtractionProcessor.RecoveryState.COMMITTED_INELIGIBLE,
                    processor.reconcile(reservation));
            assertEquals(1, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", id)));
            org.mockito.Mockito.verify(storage, org.mockito.Mockito.times(2)).get(key, pdf.length, 1048576);
            String badId = UUID.randomUUID().toString();
            String badTenant = "tenant-" + UUID.randomUUID();
            String badKey = badTenant + "/" + badId + "/1.pdf";
            storage.put(badKey, pdf);
            var badInput = new com.linh.document.entity.Documents(badId, badTenant, "course", "user", "key", "synthetic.pdf",
                    pdf.length, "a".repeat(64), badKey, "COURSE", "UPLOADED", 1, null, null, null, null);
            var badSaved = documents.createIfAbsent(badInput);
            documents.markQueued(badSaved);
            Document badReservation = actualWorker.reserveMessage(DocumentContract.INGEST_STREAM, "bad-" + badId, "1-0",
                    event(badTenant, badId, 1), "worker", "r-" + badId).orElseThrow();
            assertThrows(IllegalStateException.class, () -> processor.process(badReservation));
            Document badAudit = mongo.getCollection("extraction_message_audit")
                    .find(new Document("_id", badReservation.get("reservationSource", Document.class))).first();
            assertEquals("TERMINAL", badAudit.getString("decision"));
            assertEquals("CHECKSUM_MISMATCH", badAudit.get("terminalDecision", Document.class).getString("reason"));
            assertEquals("FAILED", mongo.getCollection("extraction_message_attempts")
                    .find(new Document("_id", IngestionJobIds.forIdentity(badId, 1))).first().getString("state"));
            assertEquals(0, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", badId)));
            String invalidId = UUID.randomUUID().toString();
            String invalidTenant = "tenant-" + UUID.randomUUID();
            String invalidKey = invalidTenant + "/" + invalidId + "/1.pdf";
            byte[] invalidPdf = "synthetic invalid pdf".getBytes(java.nio.charset.StandardCharsets.UTF_8);
            String invalidDigest = java.util.HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(invalidPdf));
            storage.put(invalidKey, invalidPdf);
            var invalidInput = new com.linh.document.entity.Documents(invalidId, invalidTenant, "course", "user", "key", "synthetic.pdf",
                    invalidPdf.length, invalidDigest, invalidKey, "COURSE", "UPLOADED", 1, null, null, null, null);
            var invalidSaved = documents.createIfAbsent(invalidInput);
            documents.markQueued(invalidSaved);
            Document invalidReservation = actualWorker.reserveMessage(DocumentContract.INGEST_STREAM, "invalid-" + invalidId, "1-0",
                    event(invalidTenant, invalidId, 1), "worker", "r-" + invalidId).orElseThrow();
            assertThrows(com.linh.document.services.extraction.PdfExtractionException.class, () -> processor.process(invalidReservation));
            Document invalidAudit = mongo.getCollection("extraction_message_audit")
                    .find(new Document("_id", invalidReservation.get("reservationSource", Document.class))).first();
            assertEquals("TERMINAL", invalidAudit.getString("decision"));
            assertEquals("PDF_INVALID", invalidAudit.get("terminalDecision", Document.class).getString("reason"));
            assertEquals("FAILED", mongo.getCollection("extraction_message_attempts")
                    .find(new Document("_id", IngestionJobIds.forIdentity(invalidId, 1))).first().getString("state"));
            assertEquals(0, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", invalidId)));
        } finally { s3.close(); }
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

    @Test void legacyObservationIsIdempotentAndConflictingBusinessIdentityIsRejected() throws Exception {
        String id = UUID.randomUUID().toString();
        String group = "audit-" + UUID.randomUUID();
        String message = "1-0";
        String payload = event("t", id, 1);
        assertTrue(worker.reserveMessage(DocumentContract.INGEST_STREAM, group, message, payload, "worker", "r1").isEmpty());
        assertTrue(worker.reserveMessage(DocumentContract.INGEST_STREAM, group, message, payload, "worker", "r1").isEmpty());
        Document source = new Document("stream", DocumentContract.INGEST_STREAM).append("group", group).append("messageId", message);
        Document audit = mongo.getCollection("extraction_message_audit").find(new Document("_id", source)).first();
        assertEquals("OBSERVED", audit.getString("decision"));
        assertEquals("UNVERIFIED", audit.getString("verification"));
        assertEquals("document-service", audit.getString("namespace"));
        assertEquals(1, mongo.getCollection("extraction_message_audit").countDocuments(new Document("_id", source)));
        assertEquals(0, mongo.getCollection("extraction_message_attempts").countDocuments(new Document("_id", IngestionJobIds.forIdentity(id, 1))));
        assertThrows(RuntimeException.class, () -> worker.reserveMessage(DocumentContract.INGEST_STREAM, group, message,
                event("other", id, 1), "worker", "r2"));
        assertEquals("t", mongo.getCollection("extraction_message_audit").find(new Document("_id", source)).first().getString("tenantId"));
        assertEquals(0, mongo.getCollection("extraction_message_attempts").countDocuments(new Document("_id", IngestionJobIds.forIdentity(id, 1))));
    }

    @Test void namespaceIdentityAndMalformedAuditAreIsolated() throws Exception {
        String group = "namespace-" + UUID.randomUUID();
        String id = UUID.randomUUID().toString();
        String job = IngestionJobIds.forIdentity(id, 1);
        var auditRepository = new com.linh.document.repository.ExtractionMessageAuditRepository(mongo);
        auditRepository.observeInNamespace("document-service", DocumentContract.INGEST_STREAM, group, "1-0", "t", id, 1, job);
        auditRepository.observeInNamespace("other-source", DocumentContract.INGEST_STREAM, group, "1-0", "t", id, 1, job);
        auditRepository.observeInNamespace("other-source", DocumentContract.INGEST_STREAM, group, "1-0", "t", id, 1, job);
        Document source = new Document("stream", DocumentContract.INGEST_STREAM).append("group", group).append("messageId", "1-0");
        Document other = new Document(source).append("namespace", "other-source");
        assertEquals(1, mongo.getCollection("extraction_message_audit").countDocuments(new Document("_id", source)));
        assertEquals(1, mongo.getCollection("extraction_message_audit").countDocuments(new Document("_id", other)));
        assertThrows(RuntimeException.class, () -> auditRepository.observeInNamespace("other-source", DocumentContract.INGEST_STREAM,
                group, "1-0", "other-tenant", id, 1, job));
        String malformed = "2-0";
        assertThrows(IllegalArgumentException.class, () -> worker.reserveMessage(DocumentContract.INGEST_STREAM, group,
                malformed, "{untrusted", "worker", "token"));
        Document malformedId = new Document("stream", DocumentContract.INGEST_STREAM).append("group", group).append("messageId", malformed);
        Document stored = mongo.getCollection("extraction_message_audit").find(new Document("_id", malformedId)).first();
        assertEquals("MALFORMED", stored.getString("classification"));
        assertEquals("OBSERVED", stored.getString("decision"));
        assertFalse(stored.containsKey("tenantId"));
        assertFalse(stored.containsKey("payload"));
        assertEquals(0, mongo.getCollection("extraction_message_attempts").countDocuments(new Document("_id", job)));
    }

    @Test void documentClassificationsCreateOnlyVerifiedStaleAndDeletedSkipDecisions() throws Exception {
        String id = fixture();
        String job = IngestionJobIds.forIdentity(id, 1);
        String group = "classify-" + UUID.randomUUID();
        assertTrue(worker.reserveMessage(DocumentContract.INGEST_STREAM, group, "1-0", event("other", id, 1), "w", "wrong").isEmpty());
        Document auditId = new Document("stream", DocumentContract.INGEST_STREAM).append("group", group).append("messageId", "1-0");
        Document audit = mongo.getCollection("extraction_message_audit").find(new Document("_id", auditId)).first();
        assertEquals("TENANT_MISMATCH", audit.getString("classification"));
        assertEquals("VERIFIED", audit.getString("verification"));
        assertEquals("OBSERVED", audit.getString("decision"));
        Document quarantine = audit.get("quarantinePublication", Document.class);
        assertNotNull(quarantine);
        assertEquals("PENDING", quarantine.getString("state"));
        assertEquals("TENANT_MISMATCH", quarantine.getString("reason"));
        String quarantineIdentity = quarantine.getString("identity");
        assertNotNull(quarantineIdentity);
        assertTrue(worker.reserveMessage(DocumentContract.INGEST_STREAM, group, "1-0",
                event("other", id, 1), "w", "wrong").isEmpty());
        audit = mongo.getCollection("extraction_message_audit").find(new Document("_id", auditId)).first();
        assertEquals(quarantineIdentity, audit.get("quarantinePublication", Document.class).getString("identity"));
        assertEquals(0, mongo.getCollection(ExtractionAttemptsRepository.COLLECTION)
                .countDocuments(new Document("tenantId", "other").append("documentId", id)));
        assertTrue(worker.reserveMessage(DocumentContract.INGEST_STREAM, group, "6-0", event("t", id, 2), "w", "future").isEmpty());
        auditId.put("messageId", "6-0");
        audit = mongo.getCollection("extraction_message_audit").find(new Document("_id", auditId)).first();
        assertEquals("FUTURE_DOCUMENT_VERSION", audit.getString("classification"));
        assertEquals("UNVERIFIED", audit.getString("verification"));
        mongo.getCollection("documents").updateOne(new Document("_id", id), new Document("$set", new Document("documentVersion", 2)));
        assertTrue(worker.reserveMessage(DocumentContract.INGEST_STREAM,
                group, "2-0", event("t", id, 1), "w", "stale").isEmpty());
        auditId.put("messageId", "2-0");
        audit = mongo.getCollection("extraction_message_audit").find(new Document("_id", auditId)).first();
        assertEquals("STALE_DOCUMENT_VERSION", audit.getString("classification"));
        assertEquals("TERMINAL", audit.getString("decision"));
        assertEquals("STALE_DOCUMENT_VERSION", audit.get("terminalDecision", Document.class).getString("reason"));
        assertEquals("SKIPPED", audit.get("terminalDecision", Document.class).getString("outcome"));
        assertEquals(2, mongo.getCollection("documents").find(new Document("_id", id)).first().getInteger("documentVersion"));
        assertFalse(mongo.getCollection("documents").find(new Document("_id", id)).first().containsKey("_d03LifecycleDecisionGuard"));
        mongo.getCollection("documents").updateOne(new Document("_id", id), new Document("$set", new Document("documentVersion", 1).append("status", "DELETED")));
        assertTrue(worker.reserveMessage(DocumentContract.INGEST_STREAM,
                group, "3-0", event("t", id, 1), "w", "deleted").isEmpty());
        auditId.put("messageId", "3-0");
        audit = mongo.getCollection("extraction_message_audit").find(new Document("_id", auditId)).first();
        assertEquals("DOCUMENT_DELETED", audit.getString("classification"));
        assertEquals("TERMINAL", audit.getString("decision"));
        assertEquals("DOCUMENT_DELETED", audit.get("terminalDecision", Document.class).getString("reason"));
        assertEquals("SKIPPED", audit.get("terminalDecision", Document.class).getString("outcome"));
        assertFalse(mongo.getCollection("documents").find(new Document("_id", id)).first().containsKey("_d03LifecycleDecisionGuard"));
        mongo.getCollection("documents").updateOne(new Document("_id", id), new Document("$set", new Document("status", "DELETING")));
        assertThrows(IllegalStateException.class, () -> worker.reserveMessage(DocumentContract.INGEST_STREAM,
                group, "4-0", event("t", id, 1), "w", "deleting"));
        auditId.put("messageId", "4-0");
        assertEquals("DOCUMENT_DELETING", mongo.getCollection("extraction_message_audit").find(new Document("_id", auditId)).first().getString("classification"));
        assertEquals("OBSERVED", mongo.getCollection("extraction_message_audit").find(new Document("_id", auditId)).first().getString("decision"));
        mongo.getCollection("documents").deleteOne(new Document("_id", id));
        assertThrows(IllegalStateException.class, () -> worker.reserveMessage(DocumentContract.INGEST_STREAM,
                group, "5-0", event("t", id, 1), "w", "missing"));
        auditId.put("messageId", "5-0");
        audit = mongo.getCollection("extraction_message_audit").find(new Document("_id", auditId)).first();
        assertEquals("DOCUMENT_MISSING", audit.getString("classification"));
        assertEquals("UNVERIFIED", audit.getString("verification"));
        assertEquals("OBSERVED", audit.getString("decision"));
        assertEquals(0, mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first().getInteger("attemptCount"));
        assertEquals(0, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", id)));
    }

    @Test void namespaceAndSourceComponentsDoNotCollideOnSeparators() {
        String unique = UUID.randomUUID().toString();
        var audits = new com.linh.document.repository.ExtractionMessageAuditRepository(mongo);
        audits.observeInNamespace("ns:" + unique, "stream:a", "group", "1-0", "t", unique, 1, "job");
        audits.observeInNamespace("ns", unique + ":stream", "a:group", "1-0", "t", unique, 1, "job");
        Document first = new Document("stream", "stream:a").append("group", "group").append("messageId", "1-0")
                .append("namespace", "ns:" + unique);
        Document second = new Document("stream", unique + ":stream").append("group", "a:group").append("messageId", "1-0")
                .append("namespace", "ns");
        assertEquals(1, mongo.getCollection("extraction_message_audit").countDocuments(new Document("_id", first)));
        assertEquals(1, mongo.getCollection("extraction_message_audit").countDocuments(new Document("_id", second)));
    }

    @Test void duplicateObservationsDistinguishSourceAndVerifyCommittedResult() throws Exception {
        String id = fixture();
        String job = IngestionJobIds.forIdentity(id, 1);
        String payload = event("t", id, 1);
        String group = "duplicate-" + UUID.randomUUID();
        String token = "owner-" + id;
        assertTrue(worker.reserveMessage(DocumentContract.INGEST_STREAM, group, "1-0", payload, "worker", token).isPresent());
        assertTrue(worker.reserveMessage(DocumentContract.INGEST_STREAM, group, "1-0", payload, "worker", token).isPresent());
        Document originalSource = new Document("stream", DocumentContract.INGEST_STREAM).append("group", group).append("messageId", "1-0");
        Document originalAudit = mongo.getCollection("extraction_message_audit").find(new Document("_id", originalSource)).first();
        assertEquals("SAME_SOURCE_IN_PROGRESS", originalAudit.get("duplicateObservation", Document.class).getString("classification"));
        assertTrue(worker.reserveMessage(DocumentContract.INGEST_STREAM, group, "2-0", payload, "other", "other-" + id).isEmpty());
        Document secondSource = new Document(originalSource).append("messageId", "2-0");
        Document secondAudit = mongo.getCollection("extraction_message_audit").find(new Document("_id", secondSource)).first();
        assertEquals("OTHER_SOURCE_IN_PROGRESS", secondAudit.get("duplicateObservation", Document.class).getString("classification"));
        var pages = new com.linh.document.repository.ExtractedPagesRepository(mongo);
        pages.initializeIndexes();
        var commit = new com.linh.document.services.extraction.impl.ExtractionCommitService(mongo,
                new TransactionTemplate(new MongoTransactionManager(mongoFactory)), pages);
        var reservationGuard = new ExtractionReservationService(mongo, new TransactionTemplate(new MongoTransactionManager(mongoFactory)));
        assertTrue(reservationGuard.prepareCommit("t", id, 1, job, "worker", token, 1));
        commit.commitSourceBound("t", id, 1, job, token, "worker", 1,
                java.util.List.of(new com.linh.document.services.extraction.ExtractedPage(1, "synthetic")));
        assertTrue(worker.reserveMessage(DocumentContract.INGEST_STREAM, group, "3-0", payload, "other", "other2-" + id).isEmpty());
        Document thirdSource = new Document(originalSource).append("messageId", "3-0");
        Document thirdAudit = mongo.getCollection("extraction_message_audit").find(new Document("_id", thirdSource)).first();
        assertEquals("OTHER_SOURCE_EXTRACTION_COMMITTED", thirdAudit.get("duplicateObservation", Document.class).getString("classification"));
        assertEquals("TERMINAL_REDELIVERY", thirdAudit.getString("classification"));
        assertEquals("OBSERVED", thirdAudit.getString("decision"));
        assertEquals(1, mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first().getInteger("attemptCount"));
        assertEquals(1L, mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first().getLong("fencingToken"));
        assertEquals(1, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", id)));
        var audits = new com.linh.document.repository.ExtractionMessageAuditRepository(mongo);
        assertEquals("SAME_SOURCE_EXTRACTION_COMMITTED", audits.observeDuplicate(DocumentContract.INGEST_STREAM, group, "1-0", "t", id, 1, job));
        assertEquals("EXTRACTION_COMMITTED", mongo.getCollection("extraction_message_audit").find(new Document("_id", originalSource)).first().getString("decision"));
    }

    @Test void terminalRedeliveryHasSeparateSourceObservationAndPreservesBudget() throws Exception {
        String id = fixture();
        String job = IngestionJobIds.forIdentity(id, 1);
        String group = "terminal-" + UUID.randomUUID();
        mongo.getCollection("extraction_message_attempts").updateOne(new Document("_id", job),
                new Document("$set", new Document("state", "EXTRACTED").append("attemptCount", 3).append("fencingToken", 3L)));
        assertTrue(worker.reserveMessage(DocumentContract.INGEST_STREAM, group, "1-0", event("t", id, 1), "w", "r").isEmpty());
        Document source = new Document("stream", DocumentContract.INGEST_STREAM).append("group", group).append("messageId", "1-0");
        Document audit = mongo.getCollection("extraction_message_audit").find(new Document("_id", source)).first();
        assertEquals("DUPLICATE_OUTCOME_UNKNOWN", audit.get("duplicateObservation", Document.class).getString("classification"));
        assertEquals("UNVERIFIED", audit.get("duplicateObservation", Document.class).getString("verification"));
        assertEquals("OBSERVED", audit.getString("decision"));
        assertEquals(3, mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first().getInteger("attemptCount"));
        assertEquals(3L, mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first().getLong("fencingToken"));
        assertEquals(0, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", id)));
    }

    @Test void legacyAndTerminalMessagesCannotCreateReservation() throws Exception {
        String legacy = UUID.randomUUID().toString();
        assertTrue(worker.reserveMessage(DocumentContract.INGEST_STREAM, "g-" + UUID.randomUUID(), "1-0", event("t", legacy, 1),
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
        assertTrue(worker.reserveMessage(DocumentContract.INGEST_STREAM, "g-" + UUID.randomUUID(), "2-0", event("t", id, 1),
                "worker", "terminal-token").isEmpty());
        Document ledger = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first();
        assertEquals(2, ledger.getInteger("attemptCount"));
        assertEquals(2L, ledger.getLong("fencingToken"));
        assertEquals("preserved", mongo.getCollection("extracted_pages").find(new Document("_id", "terminal-" + id))
                .first().getString("text"));
        String validId = fixture();
        assertTrue(worker.reserveMessage(DocumentContract.INGEST_STREAM, "g-" + UUID.randomUUID(), "2-1", event("t", validId, 1),
                "worker", "valid-" + validId).isPresent());
    }

    @Test void sameSourceObservationAllowsTakeoverWithoutResettingBudget() throws Exception {
        String id = fixture();
        String job = IngestionJobIds.forIdentity(id, 1);
        String payload = event("t", id, 1);
        String group = "takeover-" + UUID.randomUUID();
        String message = "1-0";
        assertTrue(worker.reserveMessage(DocumentContract.INGEST_STREAM, group, message, payload, "old", "old-" + id).isPresent());
        mongo.getCollection("extraction_message_attempts").updateOne(new Document("_id", job),
                new Document("$set", new Document("leaseUntil", new java.util.Date(0)).append("nextEligibleAt", new java.util.Date(0))));
        assertTrue(worker.reserveMessage(DocumentContract.INGEST_STREAM, group, message, payload, "new", "new-" + id).isPresent());
        Document ledger = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first();
        Document source = ledger.get("reservationSource", Document.class);
        Document observation = mongo.getCollection("extraction_message_audit").find(new Document("_id", source)).first();
        assertEquals(2, ledger.getInteger("attemptCount"));
        assertEquals(2L, ledger.getLong("fencingToken"));
        assertEquals("OBSERVED", observation.getString("decision"));
        assertEquals("new-" + id, observation.getString("reservationId"));
        var pages = new com.linh.document.repository.ExtractedPagesRepository(mongo);
        pages.initializeIndexes();
        var commit = new com.linh.document.services.extraction.impl.ExtractionCommitService(mongo,
                new TransactionTemplate(new MongoTransactionManager(mongoFactory)), pages);
        var reservationGuard = new ExtractionReservationService(mongo, new TransactionTemplate(new MongoTransactionManager(mongoFactory)));
        assertTrue(reservationGuard.prepareCommit("t", id, 1, job, "new", "new-" + id, 2));
        commit.commitSourceBound("t", id, 1, job, "new-" + id, "new", 2,
                java.util.List.of(new com.linh.document.services.extraction.ExtractedPage(1, "synthetic")));
        assertEquals("EXTRACTION_COMMITTED", mongo.getCollection("extraction_message_audit")
                .find(new Document("_id", source)).first().getString("decision"));
        assertTrue(worker.reserveMessage(DocumentContract.INGEST_STREAM, group, message, payload, "new", "new-" + id).isEmpty());
        assertEquals(2, mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first().getInteger("attemptCount"));
        assertEquals(1, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", id)));
    }

    @Test void takeoverPreventsOldWorkerFromCommittingPages() throws Exception {
        String id = fixture();
        String job = IngestionJobIds.forIdentity(id, 1);
        String payload = event("t", id, 1);
        assertTrue(worker.reserveMessage(DocumentContract.INGEST_STREAM, "g-" + UUID.randomUUID(), "5-0", payload, "old", "old-" + id).isPresent());
        mongo.getCollection("extraction_message_attempts").updateOne(new Document("_id", job),
                new Document("$set", new Document("leaseUntil", new java.util.Date(0))
                        .append("nextEligibleAt", new java.util.Date(0))));
        assertTrue(worker.reserveMessage(DocumentContract.INGEST_STREAM, "g-" + UUID.randomUUID(), "6-0", payload, "new", "new-" + id).isPresent());
        var pages = new com.linh.document.repository.ExtractedPagesRepository(mongo);
        pages.initializeIndexes();
        var commit = new com.linh.document.services.extraction.impl.ExtractionCommitService(mongo,
                new TransactionTemplate(new MongoTransactionManager(mongoFactory)), pages);
        assertThrows(IllegalStateException.class, () -> commit.commitSourceBound("t", id, 1, job, "old-" + id,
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
        assertTrue(worker.reserveMessage(DocumentContract.INGEST_STREAM, "g-" + UUID.randomUUID(), "7-0", event("t", id, 2),
                "worker", "future").isEmpty());
        mongo.getCollection("documents").updateOne(new Document("_id", id),
                new Document("$set", new Document("documentVersion", 2)));
        assertTrue(worker.reserveMessage(DocumentContract.INGEST_STREAM,
                "g-" + UUID.randomUUID(), "8-0", event("t", id, 1), "worker", "stale").isEmpty());
        mongo.getCollection("documents").updateOne(new Document("_id", id),
                new Document("$set", new Document("documentVersion", 1).append("status", "DELETED")));
        assertTrue(worker.reserveMessage(DocumentContract.INGEST_STREAM,
                "g-" + UUID.randomUUID(), "9-0", event("t", id, 1), "worker", "deleted").isEmpty());
        mongo.getCollection("documents").deleteOne(new Document("_id", id));
        assertThrows(IllegalStateException.class, () -> worker.reserveMessage(DocumentContract.INGEST_STREAM,
                "g-" + UUID.randomUUID(), "10-0", event("t", id, 1), "worker", "missing"));
        Document ledger = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first();
        assertEquals("REGISTERED", ledger.getString("state"));
        assertEquals(0, ledger.getInteger("attemptCount"));
        assertEquals(0L, ledger.getLong("fencingToken"));
        assertEquals(0, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", id)));
    }

    @Test void wrongTenantAndDeletingLifecycleNeverReserve() throws Exception {
        String id = fixture();
        String job = IngestionJobIds.forIdentity(id, 1);
        assertTrue(worker.reserveMessage(DocumentContract.INGEST_STREAM, "g-" + UUID.randomUUID(), "3-0", event("other", id, 1),
                "worker", "wrong-tenant").isEmpty());
        mongo.getCollection("documents").updateOne(new Document("_id", id),
                new Document("$set", new Document("status", "DELETING")));
        assertThrows(IllegalStateException.class, () -> worker.reserveMessage(DocumentContract.INGEST_STREAM, "g-" + UUID.randomUUID(), "4-0",
                event("t", id, 1), "worker", "deleting"));
        Document ledger = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first();
        assertEquals(0, ledger.getInteger("attemptCount"));
        assertEquals(0L, ledger.getLong("fencingToken"));
    }

    @Test void futurePendingDoesNotBlockAnEligibleMessageAndRecoversOnlyAfterVersionCatchesUp() throws Exception {
        String id = UUID.randomUUID().toString();
        String tenant = "future-" + id;
        String job = IngestionJobIds.forIdentity(id, 2);
        String next = fixture();
        String group = "future-group-" + id;
        String owner = "future-worker-" + id;
        String stream = DocumentContract.INGEST_STREAM;
        var documents = new DocumentsRepository(mongo, new TransactionTemplate(new MongoTransactionManager(mongoFactory)));
        Documents registered = documents.createIfAbsent(new Documents(id, tenant, "course", "uploader", id,
                "synthetic.pdf", 16, "a".repeat(64), tenant + "/" + id + ".pdf", "COURSE", "UPLOADED", 2,
                null, null, null, null));
        documents.markQueued(registered);
        // Simulate a source event ahead of the currently visible document version.
        mongo.getCollection(DocumentsRepository.DOCUMENTS).updateOne(new Document("_id", id),
                new Document("$set", new Document("documentVersion", 1)));
        redis.opsForStream().createGroup(stream, org.springframework.data.redis.connection.stream.ReadOffset.latest(), group);
        String payload = event(tenant, id, 2);
        String futureMessage = redis.opsForStream().add(MapRecord.create(stream, Map.of("payload", payload))).getValue();
        String nextPayload = event("t", next, 1);
        String nextMessage = redis.opsForStream().add(MapRecord.create(stream, Map.of("payload", nextPayload))).getValue();
        var delivered = redis.<String, String>opsForStream().read(
                org.springframework.data.redis.connection.stream.Consumer.from(group, owner),
                org.springframework.data.redis.connection.stream.StreamReadOptions.empty().count(2),
                org.springframework.data.redis.connection.stream.StreamOffset.create(stream,
                        org.springframework.data.redis.connection.stream.ReadOffset.lastConsumed()));
        assertEquals(2, delivered.size());
        assertThrows(IllegalStateException.class,
                () -> worker.reserveMessage(stream, group, futureMessage, payload, owner, "future-" + id));
        assertEquals("FUTURE_DOCUMENT_VERSION", mongo.getCollection("extraction_message_audit")
                .find(new Document("_id", new Document("stream", stream).append("group", group)
                        .append("messageId", futureMessage))).first().getString("classification"));
        Document nextDocument = mongo.getCollection(DocumentsRepository.DOCUMENTS).find(new Document("_id", next)).first();
        mongo.getCollection(DocumentsRepository.DOCUMENTS).deleteOne(new Document("_id", next));
        assertThrows(IllegalStateException.class,
                () -> worker.reserveMessage(stream, group, nextMessage, nextPayload, owner, "missing-" + next));
        mongo.getCollection(DocumentsRepository.DOCUMENTS).insertOne(nextDocument);
        var recovery = new PendingExtractionRecovery(redis, mongo, worker, null, group, owner, 1000, 1000, 1);
        recovery.scan();
        Thread.sleep(1100L);
        recovery.scan();
        recovery.scan();
        recovery.scan();
        assertEquals(0, mongo.getCollection(ExtractionAttemptsRepository.COLLECTION)
                .find(new Document("_id", job)).first().getInteger("attemptCount"));
        assertEquals(1, mongo.getCollection(ExtractionAttemptsRepository.COLLECTION)
                .find(new Document("_id", IngestionJobIds.forIdentity(next, 1))).first().getInteger("attemptCount"));
        assertEquals(2, redis.opsForStream().pending(stream, group).getTotalPendingMessages());

        mongo.getCollection(DocumentsRepository.DOCUMENTS).updateOne(new Document("_id", id),
                new Document("$set", new Document("documentVersion", 2)));
        Thread.sleep(1100L);
        recovery.scan();
        recovery.scan();
        recovery.scan();
        var recovered = mongo.getCollection(ExtractionAttemptsRepository.COLLECTION).find(new Document("_id", job)).first();
        assertEquals(1, recovered.getInteger("attemptCount"));
        assertEquals(1L, recovered.getLong("fencingToken"));
        assertEquals(2, redis.opsForStream().pending(stream, group).getTotalPendingMessages());
    }

    @Test void pendingMissingDocumentIsReconciledAfterBoundedIdleWithoutAckOrEarlyAttempt() throws Exception {
        String id = UUID.randomUUID().toString();
        String tenant = "pending-missing-" + id;
        String job = IngestionJobIds.forIdentity(id, 1);
        String group = "pending-missing-group-" + id;
        String owner = "pending-missing-worker-" + id;
        String stream = DocumentContract.INGEST_STREAM;
        var transactions = new TransactionTemplate(new MongoTransactionManager(mongoFactory));
        var documents = new DocumentsRepository(mongo, transactions);
        Documents registered = documents.createIfAbsent(new Documents(id, tenant, "course", "uploader", id,
                "synthetic.pdf", 16, "a".repeat(64), tenant + "/" + id + ".pdf", "COURSE", "UPLOADED", 1,
                null, null, null, null));
        documents.markQueued(registered);
        String payload = event(tenant, id, 1);
        redis.opsForStream().createGroup(stream, org.springframework.data.redis.connection.stream.ReadOffset.latest(), group);
        String messageId = redis.opsForStream().add(MapRecord.create(stream, Map.of("payload", payload))).getValue();
        var delivered = redis.<String, String>opsForStream().read(
                org.springframework.data.redis.connection.stream.Consumer.from(group, owner),
                org.springframework.data.redis.connection.stream.StreamReadOptions.empty().count(1),
                org.springframework.data.redis.connection.stream.StreamOffset.create(stream,
                        org.springframework.data.redis.connection.stream.ReadOffset.lastConsumed()));
        assertNotNull(delivered);
        assertEquals(messageId, delivered.get(0).getId().getValue());

        mongo.getCollection(DocumentsRepository.DOCUMENTS).deleteOne(new Document("_id", id));
        assertThrows(IllegalStateException.class,
                () -> worker.reserveMessage(stream, group, messageId, payload, owner, "missing-" + id));
        Document jobBeforeRecovery = mongo.getCollection(ExtractionAttemptsRepository.COLLECTION)
                .find(new Document("_id", job)).first();
        assertEquals("DOCUMENT_MISSING", mongo.getCollection("extraction_message_audit")
                .find(new Document("_id", new Document("stream", stream).append("group", group).append("messageId", messageId)))
                .first().getString("classification"));
        assertEquals(0, jobBeforeRecovery.getInteger("attemptCount"));
        assertEquals(1, redis.opsForStream().pending(stream, group).getTotalPendingMessages());

        // Repeated Redis delivery is independent of the application execution budget.
        for (int delivery = 0; delivery < 32; delivery++) {
            var redelivered = redis.<String, String>opsForStream().read(
                    org.springframework.data.redis.connection.stream.Consumer.from(group, owner),
                    org.springframework.data.redis.connection.stream.StreamReadOptions.empty().count(1),
                    org.springframework.data.redis.connection.stream.StreamOffset.create(stream,
                            org.springframework.data.redis.connection.stream.ReadOffset.from("0-0")));
            assertNotNull(redelivered);
            assertEquals(messageId, redelivered.get(0).getId().getValue());
        }
        var pending = redis.opsForStream().pending(stream, group, Range.unbounded(), 1);
        assertTrue(pending.get(0).getTotalDeliveryCount() >= 33);
        assertEquals(0, mongo.getCollection(ExtractionAttemptsRepository.COLLECTION)
                .find(new Document("_id", job)).first().getInteger("attemptCount"));

        var recovery = new PendingExtractionRecovery(redis, mongo, worker, null, group, owner, 1000, 1000, 10);
        var scheduler = recovery.taskScheduler();
        scheduler.initialize();
        var scheduled = scheduler.scheduleWithFixedDelay(recovery::scan, java.time.Duration.ofSeconds(1));
        try {
            Thread.sleep(3200L);
        } finally {
            scheduled.cancel(false);
            scheduler.shutdown();
            assertTrue(scheduler.getScheduledExecutor().awaitTermination(5, TimeUnit.SECONDS),
                    "Recovery scheduler must finish its in-flight scan before measuring deliveries");
        }
        long deliveriesDuringWait = redis.opsForStream().pending(stream, group, Range.unbounded(), 1)
                .get(0).getTotalDeliveryCount() - pending.get(0).getTotalDeliveryCount();
        assertTrue(deliveriesDuringWait >= 1 && deliveriesDuringWait <= 5, "Recovery must poll at a bounded rate");
        assertEquals(0, mongo.getCollection(ExtractionAttemptsRepository.COLLECTION)
                .find(new Document("_id", job)).first().getInteger("attemptCount"));
        mongo.getCollection(DocumentsRepository.DOCUMENTS).insertOne(new Document("_id", id).append("tenantId", tenant)
                .append("documentVersion", 1).append("status", "QUEUED"));
        recovery.scan();
        int attemptsAfterDocumentReturn = mongo.getCollection(ExtractionAttemptsRepository.COLLECTION)
                .find(new Document("_id", job)).first().getInteger("attemptCount");
        assertTrue(attemptsAfterDocumentReturn <= 1, "Recovery must not spend multiple attempts for one pending entry");

        Thread.sleep(1100L);
        recovery.scan();
        Document recovered = mongo.getCollection(ExtractionAttemptsRepository.COLLECTION).find(new Document("_id", job)).first();
        assertEquals(1, recovered.getInteger("attemptCount"));
        assertEquals(1L, recovered.getLong("fencingToken"));
        assertEquals("PROCESSING", recovered.getString("state"));
        assertEquals("DOCUMENT_PRESENT", mongo.getCollection("extraction_message_audit")
                .find(new Document("_id", new Document("stream", stream).append("group", group).append("messageId", messageId)))
                .first().getString("classification"));
        assertEquals(0, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", id)));
        assertEquals(1, redis.opsForStream().pending(stream, group).getTotalPendingMessages());
    }
}
