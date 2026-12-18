package com.linh.document.services.queue.impl;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.linh.document.constants.DocumentContract;
import com.linh.document.repository.ExtractionAttemptsRepository;
import com.linh.document.repository.ExtractionMessageAuditRepository;
import com.linh.document.services.extraction.impl.ExtractionReservationService;
import com.linh.document.services.extraction.impl.PreparedAttemptService;
import com.linh.document.utils.IngestionJobIds;
import io.lettuce.core.ClientOptions;
import java.net.URI;
import java.time.Duration;
import java.util.Map;
import java.util.UUID;
import org.bson.Document;
import org.junit.jupiter.api.*;
import org.springframework.data.mongodb.MongoTransactionManager;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.SimpleMongoClientDatabaseFactory;
import org.springframework.data.redis.connection.RedisStandaloneConfiguration;
import org.springframework.data.redis.connection.lettuce.LettuceClientConfiguration;
import org.springframework.data.redis.connection.lettuce.LettuceConnectionFactory;
import org.springframework.data.redis.connection.stream.Consumer;
import org.springframework.data.redis.connection.stream.MapRecord;
import org.springframework.data.redis.connection.stream.ReadOffset;
import org.springframework.data.redis.connection.stream.StreamOffset;
import org.springframework.data.redis.connection.stream.StreamReadOptions;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.transaction.support.TransactionTemplate;

/** Kiểm tra publication retry bằng MongoDB và Redis AOF sandbox. */
class PreparedRetryPublisherTest {
    @org.junit.jupiter.api.BeforeAll
    static void startNativeMinio() throws Exception {
        NativeMinioFixture.start();
    }

    @org.junit.jupiter.api.AfterAll
    static void stopNativeMinio() throws Exception {
        NativeMinioFixture.stop();
    }

    private static SimpleMongoClientDatabaseFactory factory;
    private static MongoTemplate mongo;
    private static TransactionTemplate transactions;
    private static LettuceConnectionFactory redisFactory;
    private static StringRedisTemplate redis;
    private static PreparedRetryPublisher publisher;

    @BeforeAll static void connect() {
        String uri = System.getenv("DOCUMENT_PAGES_TEST_MONGODB_URI");
        String port = System.getenv("P03_REDIS_PORT");
        Assumptions.assumeTrue(uri != null && port != null, "Dedicated MongoDB and Redis fixtures required");
        assertEquals("127.0.0.1", URI.create(uri).getHost());
        assertEquals("/d03_pages_fixture", URI.create(uri).getPath());
        factory = new SimpleMongoClientDatabaseFactory(uri);
        mongo = new MongoTemplate(factory);
        transactions = new TransactionTemplate(new MongoTransactionManager(factory));
        redisFactory = redisFactory(port);
        redis = new StringRedisTemplate(redisFactory);
        redis.afterPropertiesSet();
        publisher = new PreparedRetryPublisher(mongo, transactions, new RedisIngestionQueueImpl(redis, new ObjectMapper()));
    }

    @AfterAll static void close() throws Exception {
        if (redisFactory != null) redisFactory.destroy();
        if (factory != null) factory.destroy();
    }

    @Test void publishesPreparedAttemptDurablyAndListenerReservesSameIdentity() {
        String document = UUID.randomUUID().toString();
        String tenant = "retry-publisher-" + document;
        String job = IngestionJobIds.forIdentity(document, 1);
        String attempt = "attempt-" + document;
        String group = "retry-publisher-" + document;
        String owner = "worker-" + document;
        fixture(tenant, document, job, attempt);
        String stream = DocumentContract.INGEST_STREAM;
        redis.opsForStream().add(MapRecord.create(stream, Map.of("payload", "bootstrap")));
        redis.opsForStream().createGroup(stream, ReadOffset.latest(), group);
        assertTrue(publisher.publish(tenant, document, 1, job, attempt, "claim-" + document, 60000, 3000));
        Document intent = mongo.getCollection("extraction_publication_intents").find(new Document("_id", job)).first();
        assertEquals("CONFIRMED", intent.getString("retryPublicationState"));
        assertEquals(attempt, intent.getString("retryPublicationId"));
        assertEquals("QUEUED", mongo.getCollection("documents").find(new Document("_id", document)).first().getString("status"));
        assertEquals("QUEUED", mongo.getCollection("ingestion_jobs").find(new Document("_id", job)).first().getString("status"));
        assertEquals(0, mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first().getInteger("attemptCount"));
        var records = redis.<String, String>opsForStream().read(Consumer.from(group, owner),
                StreamReadOptions.empty().count(1).block(Duration.ofSeconds(3)), StreamOffset.create(stream, ReadOffset.lastConsumed()));
        assertNotNull(records);
        assertEquals(1, records.size());
        var worker = new RedisExtractionWorker(new ExtractionAttemptsRepository(mongo),
                new ExtractionReservationService(mongo, transactions), new ObjectMapper(), new ExtractionMessageAuditRepository(mongo));
        new RedisExtractionStreamListener(worker, group, owner).onMessage(records.get(0));
        Document ledger = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first();
        assertEquals(attempt, ledger.getString("reservationId"));
        assertEquals(1, ledger.getInteger("attemptCount"));
        assertEquals(1L, ledger.getLong("fencingToken"));
        assertEquals("PROCESSING", mongo.getCollection("ingestion_attempts").find(new Document("_id", attempt)).first().getString("status"));
        assertEquals("PROCESSING", mongo.getCollection("documents").find(new Document("_id", document)).first().getString("status"));
        assertEquals(1, redis.opsForStream().pending(stream, group).getTotalPendingMessages());
        assertFalse(publisher.publish(tenant, document, 1, job, attempt, "claim-again-" + document, 60000, 3000));
        assertEquals(1, mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first().getInteger("attemptCount"));
    }

    @Test void noAofNeverConfirmsOrQueuesRetry() {
        String port = System.getenv("D03_REDIS_NO_AOF_PORT");
        Assumptions.assumeTrue(port != null, "Dedicated no-AOF Redis fixture required");
        String document = UUID.randomUUID().toString();
        String tenant = "retry-noaof-" + document;
        String job = IngestionJobIds.forIdentity(document, 1);
        String attempt = "attempt-" + document;
        fixture(tenant, document, job, attempt);
        LettuceConnectionFactory noAof = redisFactory(port);
        try {
            StringRedisTemplate template = new StringRedisTemplate(noAof);
            template.afterPropertiesSet();
            var noAofPublisher = new PreparedRetryPublisher(mongo, transactions,
                    new RedisIngestionQueueImpl(template, new ObjectMapper()));
            assertThrows(RuntimeException.class, () -> noAofPublisher.publish(tenant, document, 1, job, attempt,
                    "claim-" + document, 60000, 1000));
            Document intent = mongo.getCollection("extraction_publication_intents").find(new Document("_id", job)).first();
            assertEquals("RECONCILIATION_REQUIRED", intent.getString("retryPublicationState"));
            assertEquals("RETRY_PENDING", mongo.getCollection("documents").find(new Document("_id", document)).first().getString("status"));
            assertEquals(0, mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first().getInteger("attemptCount"));
        } finally { noAof.destroy(); }
    }

    @Test void expiredClaimCannotConfirmAnAlreadyDurableStreamWrite() {
        String document = UUID.randomUUID().toString();
        String tenant = "retry-expired-" + document;
        String job = IngestionJobIds.forIdentity(document, 1);
        String attempt = "attempt-" + document;
        String group = "retry-expired-" + document;
        fixture(tenant, document, job, attempt);
        String stream = DocumentContract.INGEST_STREAM;
        redis.opsForStream().add(MapRecord.create(stream, Map.of("payload", "bootstrap")));
        redis.opsForStream().createGroup(stream, ReadOffset.latest(), group);
        var queue = org.mockito.Mockito.spy(new RedisIngestionQueueImpl(redis, new ObjectMapper()));
        org.mockito.Mockito.doAnswer(call -> {
            boolean durable = (boolean) call.callRealMethod();
            mongo.getCollection("extraction_publication_intents").updateOne(new Document("_id", job),
                    new Document("$set", new Document("retryLeaseUntil", new java.util.Date(0))));
            return durable;
        }).when(queue).enqueuePreparedDurably(tenant, document, 1, job, attempt, 3000);
        var delayed = new PreparedRetryPublisher(mongo, transactions, queue);
        assertFalse(delayed.publish(tenant, document, 1, job, attempt, "claim-" + document, 60000, 3000));
        Document intent = mongo.getCollection("extraction_publication_intents").find(new Document("_id", job)).first();
        assertEquals("RECONCILIATION_REQUIRED", intent.getString("retryPublicationState"));
        assertEquals("RETRY_PENDING", mongo.getCollection("documents").find(new Document("_id", document)).first().getString("status"));
        assertEquals(0, mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first().getInteger("attemptCount"));
        var records = redis.<String, String>opsForStream().read(Consumer.from(group, "reader"),
                StreamReadOptions.empty().count(1).block(Duration.ofSeconds(3)), StreamOffset.create(stream, ReadOffset.lastConsumed()));
        assertNotNull(records);
        assertEquals(1, records.size());
        assertEquals(1, redis.opsForStream().pending(stream, group).getTotalPendingMessages());
        assertFalse(delayed.publish(tenant, document, 1, job, attempt, "new-" + document, 60000, 3000));
    }

    @Test void wrongTenantCannotClaimOrPublish() {
        String document = UUID.randomUUID().toString();
        String tenant = "retry-tenant-" + document;
        String job = IngestionJobIds.forIdentity(document, 1);
        String attempt = "attempt-" + document;
        fixture(tenant, document, job, attempt);
        Long before = redis.opsForStream().size(DocumentContract.INGEST_STREAM);
        assertFalse(publisher.publish("other-" + tenant, document, 1, job, attempt, "claim-" + document, 60000, 3000));
        assertEquals(before, redis.opsForStream().size(DocumentContract.INGEST_STREAM));
        Document intent = mongo.getCollection("extraction_publication_intents").find(new Document("_id", job)).first();
        assertFalse(intent.containsKey("retryPublicationState"));
        assertEquals(0, mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first().getInteger("attemptCount"));
        assertEquals("RETRY_PENDING", mongo.getCollection("documents").find(new Document("_id", document)).first().getString("status"));
    }

    @Test void actualRetryPublicationExtractsPdfFromSandbox() throws Exception {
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
        String bucket = "d03-retry-e2e-" + UUID.randomUUID().toString().replace("-", "");
        s3.createBucket(software.amazon.awssdk.services.s3.model.CreateBucketRequest.builder().bucket(bucket).build());
        try {
            var bytes = new java.io.ByteArrayOutputStream();
            try (var pdf = new org.apache.pdfbox.pdmodel.PDDocument()) {
                var page = new org.apache.pdfbox.pdmodel.PDPage();
                pdf.addPage(page);
                try (var content = new org.apache.pdfbox.pdmodel.PDPageContentStream(pdf, page)) {
                    content.beginText();
                    content.setFont(new org.apache.pdfbox.pdmodel.font.PDType1Font(
                            org.apache.pdfbox.pdmodel.font.Standard14Fonts.FontName.HELVETICA), 12);
                    content.newLineAtOffset(40, 700);
                    content.showText("Synthetic retry extraction");
                    content.endText();
                }
                pdf.save(bytes);
            }
            byte[] pdf = bytes.toByteArray();
            String document = UUID.randomUUID().toString();
            String tenant = "retry-e2e-" + document;
            String job = IngestionJobIds.forIdentity(document, 1);
            String attempt = "attempt-" + document;
            String group = "retry-e2e-" + document;
            String owner = "worker-" + document;
            String key = tenant + "/" + document + "/1.pdf";
            String digest = java.util.HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(pdf));
            fixture(tenant, document, job, attempt);
            mongo.getCollection("documents").updateOne(new Document("_id", document), new Document("$set",
                    new Document("storageKey", key).append("byteSize", pdf.length).append("checksumSha256", digest)));
            var storage = org.mockito.Mockito.spy(new com.linh.document.services.storage.impl.S3DocumentObjectStoreImpl(s3, bucket));
            storage.put(key, pdf);
            var configuration = new com.linh.document.configuration.MongoPersistenceConfiguration();
            var durableTransactions = configuration.documentTransactions(configuration.documentTransactionManager(factory));
            var documents = new com.linh.document.repository.DocumentsRepository(mongo, durableTransactions);
            var pages = new com.linh.document.repository.ExtractedPagesRepository(mongo);
            pages.initializeIndexes();
            var reservations = new ExtractionReservationService(mongo, durableTransactions);
            var worker = new RedisExtractionWorker(new ExtractionAttemptsRepository(mongo), reservations,
                    new ObjectMapper(), new ExtractionMessageAuditRepository(mongo));
            var processor = new com.linh.document.services.extraction.impl.DocumentExtractionProcessor(documents, reservations,
                    storage, new com.linh.document.services.extraction.impl.PdfBoxTextExtractor(),
                    new com.linh.document.services.extraction.impl.ExtractionCommitService(mongo, durableTransactions, pages),
                    1048576, new ExtractionMessageAuditRepository(mongo));
            String stream = DocumentContract.INGEST_STREAM;
            redis.opsForStream().add(MapRecord.create(stream, Map.of("payload", "bootstrap")));
            redis.opsForStream().createGroup(stream, ReadOffset.latest(), group);
            assertTrue(publisher.publish(tenant, document, 1, job, attempt, "claim-" + document, 60000, 3000));
            var records = redis.<String, String>opsForStream().read(Consumer.from(group, owner),
                    StreamReadOptions.empty().count(1).block(Duration.ofSeconds(3)), StreamOffset.create(stream, ReadOffset.lastConsumed()));
            assertNotNull(records);
            assertEquals(1, records.size());
            new RedisExtractionStreamListener(worker, processor, group, owner).onMessage(records.get(0));
            Document ledger = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first();
            Document saved = mongo.getCollection("documents").find(new Document("_id", document)).first();
            Document page = mongo.getCollection("extracted_pages").find(new Document("documentId", document)).first();
            assertEquals("EXTRACTED", ledger.getString("state"));
            assertEquals(attempt, ledger.getString("reservationId"));
            assertEquals(1, ledger.getInteger("attemptCount"));
            assertEquals(1L, ledger.getLong("fencingToken"));
            assertEquals("PROCESSING", saved.getString("status"));
            assertEquals(1, saved.getInteger("pageCount"));
            assertEquals(tenant, page.getString("tenantId"));
            assertEquals(1, page.getInteger("documentVersion"));
            assertEquals(1, page.getInteger("pageNumber"));
            assertEquals("Synthetic retry extraction", page.getString("extractedText"));
            assertEquals(1, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", document)));
            assertEquals("CONFIRMED", mongo.getCollection("extraction_publication_intents")
                    .find(new Document("_id", job)).first().getString("retryPublicationState"));
            assertEquals(1, redis.opsForStream().pending(stream, group).getTotalPendingMessages());
            org.mockito.Mockito.verify(storage, org.mockito.Mockito.times(1)).get(key, pdf.length, 1048576);
        } finally { s3.close(); }
    }

    @Test void configuredDispatcherAutomaticallyPublishesPreparedRetry() throws Exception {
        String document = UUID.randomUUID().toString();
        String tenant = "retry-dispatch-" + document;
        String job = IngestionJobIds.forIdentity(document, 1);
        String attempt = "attempt-" + document;
        String group = "retry-dispatch-" + document;
        String isolatedUri = System.getenv("DOCUMENT_PAGES_TEST_MONGODB_URI").replace("/d03_pages_fixture", "/d03_dispatch_" + document.replace("-", ""));
        var isolatedFactory = new SimpleMongoClientDatabaseFactory(isolatedUri);
        var isolatedMongo = new MongoTemplate(isolatedFactory);
        var isolatedTransactions = new TransactionTemplate(new MongoTransactionManager(isolatedFactory));
        fixture(isolatedMongo, isolatedTransactions, tenant, document, job, attempt);
        var isolatedPublisher = new PreparedRetryPublisher(isolatedMongo, isolatedTransactions,
                new RedisIngestionQueueImpl(redis, new ObjectMapper()));
        String stream = DocumentContract.INGEST_STREAM;
        redis.opsForStream().add(MapRecord.create(stream, Map.of("payload", "bootstrap")));
        redis.opsForStream().createGroup(stream, ReadOffset.latest(), group);
        try (var context = new org.springframework.context.annotation.AnnotationConfigApplicationContext()) {
            context.getEnvironment().getPropertySources().addFirst(new org.springframework.core.env.MapPropertySource("fixture", Map.of(
                    "document.prepared-retry.dispatch.enabled", "true", "document.prepared-retry.dispatch.delay-ms", "1000")));
            context.registerBean(MongoTemplate.class, () -> isolatedMongo);
            context.registerBean(PreparedRetryPublisher.class, () -> isolatedPublisher);
            context.register(PreparedRetryDispatcher.class);
            context.refresh();
            var records = redis.<String, String>opsForStream().read(Consumer.from(group, "reader"),
                    StreamReadOptions.empty().count(1).block(Duration.ofSeconds(15)), StreamOffset.create(stream, ReadOffset.lastConsumed()));
            assertNotNull(records);
            assertEquals(1, records.size());
            assertTrue(records.get(0).getValue().get("payload").contains(attempt));
            long deadline = System.nanoTime() + Duration.ofSeconds(10).toNanos();
            Document intent;
            do {
                intent = isolatedMongo.getCollection("extraction_publication_intents").find(new Document("_id", job)).first();
                if ("CONFIRMED".equals(intent.getString("retryPublicationState"))) break;
                Thread.sleep(25);
            } while (System.nanoTime() < deadline);
            assertEquals("CONFIRMED", intent.getString("retryPublicationState"));
            assertEquals(attempt, intent.getString("retryPublicationId"));
            assertEquals("QUEUED", isolatedMongo.getCollection("documents").find(new Document("_id", document)).first().getString("status"));
            assertEquals(0, isolatedMongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first().getInteger("attemptCount"));
            assertEquals(1, redis.opsForStream().pending(stream, group).getTotalPendingMessages());
        } finally { isolatedFactory.destroy(); }
    }

    @Test void earlyStreamDeliveryWaitsForDurableConfirmation() throws Exception {
        String document = UUID.randomUUID().toString();
        String tenant = "early-retry-" + document;
        String job = IngestionJobIds.forIdentity(document, 1);
        String attempt = "attempt-" + document;
        String group = "early-retry-" + document;
        String owner = "worker-" + document;
        fixture(tenant, document, job, attempt);
        String stream = DocumentContract.INGEST_STREAM;
        redis.opsForStream().add(MapRecord.create(stream, Map.of("payload", "bootstrap")));
        redis.opsForStream().createGroup(stream, ReadOffset.latest(), group);
        var afterRedis = new java.util.concurrent.CountDownLatch(1);
        var allowConfirmation = new java.util.concurrent.CountDownLatch(1);
        var delivered = new java.util.concurrent.CountDownLatch(1);
        var failure = new java.util.concurrent.atomic.AtomicReference<Throwable>();
        var queue = org.mockito.Mockito.spy(new RedisIngestionQueueImpl(redis, new ObjectMapper()));
        org.mockito.Mockito.doAnswer(call -> {
            boolean durable = (boolean) call.callRealMethod();
            afterRedis.countDown();
            if (!allowConfirmation.await(20, java.util.concurrent.TimeUnit.SECONDS)) throw new IllegalStateException("confirmation barrier timeout");
            return durable;
        }).when(queue).enqueuePreparedDurably(tenant, document, 1, job, attempt, 3000);
        var delayedPublisher = new PreparedRetryPublisher(mongo, transactions, queue);
        var worker = new RedisExtractionWorker(new ExtractionAttemptsRepository(mongo),
                new ExtractionReservationService(mongo, transactions), new ObjectMapper(), new ExtractionMessageAuditRepository(mongo));
        var listener = new RedisExtractionStreamListener(worker, group, owner);
        var executor = java.util.concurrent.Executors.newSingleThreadExecutor();
        var options = org.springframework.data.redis.stream.StreamMessageListenerContainer
                .StreamMessageListenerContainerOptions.builder().pollTimeout(Duration.ofMillis(100)).executor(executor)
                .errorHandler(error -> failure.compareAndSet(null, error))
                .serializer(new org.springframework.data.redis.serializer.StringRedisSerializer()).build();
        var container = org.springframework.data.redis.stream.StreamMessageListenerContainer.create(redisFactory, options);
        container.receive(Consumer.from(group, owner), StreamOffset.create(stream, ReadOffset.lastConsumed()), message -> {
            try { listener.onMessage(message); } catch (Throwable error) { failure.compareAndSet(null, error); }
            finally { delivered.countDown(); }
        });
        try (var publishing = java.util.concurrent.Executors.newSingleThreadExecutor()) {
            container.start();
            var publication = publishing.submit(() -> delayedPublisher.publish(tenant, document, 1, job, attempt,
                    "claim-" + document, 60000, 3000));
            try {
                assertTrue(afterRedis.await(20, java.util.concurrent.TimeUnit.SECONDS));
                assertTrue(delivered.await(20, java.util.concurrent.TimeUnit.SECONDS));
                assertNull(failure.get());
                assertEquals(0, mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first().getInteger("attemptCount"));
                assertEquals("PREPARED", mongo.getCollection("ingestion_attempts").find(new Document("_id", attempt)).first().getString("status"));
                assertEquals(1, redis.opsForStream().pending(stream, group).getTotalPendingMessages());
            } finally { allowConfirmation.countDown(); }
            assertTrue(publication.get(20, java.util.concurrent.TimeUnit.SECONDS));
            container.stop();
            executor.shutdown();
            assertTrue(executor.awaitTermination(10, java.util.concurrent.TimeUnit.SECONDS));
            assertNull(failure.get());
            var pending = redis.<String, String>opsForStream().read(Consumer.from(group, owner),
                    StreamReadOptions.empty().count(1), StreamOffset.create(stream, ReadOffset.from("0-0")));
            assertNotNull(pending); assertEquals(1, pending.size());
            listener.onMessage(pending.get(0));
            Document ledger = mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first();
            assertEquals(attempt, ledger.getString("reservationId"));
            assertEquals(1, ledger.getInteger("attemptCount"));
            assertEquals(1L, ledger.getLong("fencingToken"));
            assertEquals(1, redis.opsForStream().pending(stream, group).getTotalPendingMessages());
        } finally {
            allowConfirmation.countDown();
            container.stop();
            executor.shutdownNow();
            assertTrue(executor.awaitTermination(10, java.util.concurrent.TimeUnit.SECONDS));
        }
    }

    @Test void schedulerRecoversEarlyPendingWithoutBlockingAnotherJob() throws Exception {
        String document = UUID.randomUUID().toString();
        String tenant = "pending-recovery-" + document;
        String job = IngestionJobIds.forIdentity(document, 1);
        String attempt = "attempt-" + document;
        String group = "pending-recovery-" + document;
        String owner = "worker-" + document;
        String uri = System.getenv("DOCUMENT_PAGES_TEST_MONGODB_URI").replace("/d03_pages_fixture", "/d03_pending_" + document.replace("-", ""));
        var localFactory = new SimpleMongoClientDatabaseFactory(uri);
        var localMongo = new MongoTemplate(localFactory);
        var localTransactions = new TransactionTemplate(new MongoTransactionManager(localFactory));
        fixture(localMongo, localTransactions, tenant, document, job, attempt);
        String second = UUID.randomUUID().toString();
        String secondJob = IngestionJobIds.forIdentity(second, 1);
        localMongo.getCollection("documents").insertOne(new Document("_id", second).append("tenantId", tenant)
                .append("documentVersion", 1).append("status", "QUEUED"));
        localMongo.getCollection("ingestion_jobs").insertOne(new Document("_id", secondJob).append("tenantId", tenant)
                .append("documentId", second).append("documentVersion", 1).append("status", "QUEUED"));
        localMongo.getCollection("extraction_message_attempts").insertOne(new Document("_id", secondJob).append("tenantId", tenant)
                .append("documentId", second).append("documentVersion", 1).append("state", "REGISTERED")
                .append("registration", "D03_REGISTERED").append("attemptCount", 0).append("fencingToken", 0L));
        String stream = DocumentContract.INGEST_STREAM;
        redis.opsForStream().add(MapRecord.create(stream, Map.of("payload", "bootstrap")));
        redis.opsForStream().createGroup(stream, ReadOffset.latest(), group);
        var queue = org.mockito.Mockito.spy(new RedisIngestionQueueImpl(redis, new ObjectMapper()));
        var afterRedis = new java.util.concurrent.CountDownLatch(1);
        var allowConfirmation = new java.util.concurrent.CountDownLatch(1);
        org.mockito.Mockito.doAnswer(call -> {
            boolean durable = (boolean) call.callRealMethod();
            afterRedis.countDown();
            if (!allowConfirmation.await(30, java.util.concurrent.TimeUnit.SECONDS)) throw new IllegalStateException("confirmation barrier timeout");
            return durable;
        }).when(queue).enqueuePreparedDurably(tenant, document, 1, job, attempt, 3000);
        var localPublisher = new PreparedRetryPublisher(localMongo, localTransactions, queue);
        var worker = org.mockito.Mockito.spy(new RedisExtractionWorker(new ExtractionAttemptsRepository(localMongo),
                new ExtractionReservationService(localMongo, localTransactions), new ObjectMapper(), new ExtractionMessageAuditRepository(localMongo)));
        var processor = org.mockito.Mockito.mock(com.linh.document.services.extraction.impl.DocumentExtractionProcessor.class);
        var listener = new RedisExtractionStreamListener(worker, processor, group, owner);
        var received = new java.util.concurrent.CountDownLatch(2);
        var seenJobs = new java.util.concurrent.ConcurrentHashMap<String, String>();
        var failure = new java.util.concurrent.atomic.AtomicReference<Throwable>();
        var executor = java.util.concurrent.Executors.newSingleThreadExecutor();
        var options = org.springframework.data.redis.stream.StreamMessageListenerContainer.StreamMessageListenerContainerOptions.builder()
                .pollTimeout(Duration.ofMillis(100)).executor(executor).errorHandler(error -> failure.compareAndSet(null, error))
                .serializer(new org.springframework.data.redis.serializer.StringRedisSerializer()).build();
        var container = org.springframework.data.redis.stream.StreamMessageListenerContainer.create(redisFactory, options);
        container.receive(Consumer.from(group, owner), StreamOffset.create(stream, ReadOffset.lastConsumed()), message -> {
            String sourceJob;
            try {
                sourceJob = new ObjectMapper().readTree(message.getValue().get("payload")).path("jobId").asText();
            } catch (Exception unrelated) {
                return;
            }
            if (!job.equals(sourceJob) && !secondJob.equals(sourceJob)) return;
            try { listener.onMessage(message); } catch (Throwable error) { failure.compareAndSet(null, error); }
            finally { if (seenJobs.putIfAbsent(sourceJob, message.getId().getValue()) == null) received.countDown(); }
        });
        try (var pool = java.util.concurrent.Executors.newSingleThreadExecutor();
                var context = new org.springframework.context.annotation.AnnotationConfigApplicationContext()) {
            context.getEnvironment().getPropertySources().addFirst(new org.springframework.core.env.MapPropertySource("fixture", Map.of(
                    "document.extraction.pending-recovery.enabled", "true", "document.extraction.pending-recovery.group", group,
                    "document.extraction.pending-recovery.consumer", owner, "document.extraction.pending-recovery.delay-ms", "1000",
                    "document.extraction.pending-recovery.min-idle-ms", "1000")));
            context.registerBean(StringRedisTemplate.class, () -> redis);
            context.registerBean(MongoTemplate.class, () -> localMongo);
            context.registerBean(RedisExtractionWorker.class, () -> worker);
            context.registerBean(com.linh.document.services.extraction.impl.DocumentExtractionProcessor.class, () -> processor);
            context.register(PendingExtractionRecovery.class);
            context.refresh();
            container.start();
            var publishing = pool.submit(() -> localPublisher.publish(tenant, document, 1, job, attempt, "claim-" + document, 60000, 3000));
            try {
                assertTrue(afterRedis.await(20, java.util.concurrent.TimeUnit.SECONDS));
                String payload = new ObjectMapper().writeValueAsString(Map.of("event", DocumentContract.INGEST_EVENT,
                        "eventVersion", DocumentContract.EVENT_VERSION, "tenantId", tenant, "documentId", second,
                        "documentVersion", 1, "jobId", secondJob));
                redis.opsForStream().add(MapRecord.create(stream, Map.of("payload", payload)));
                assertTrue(received.await(20, java.util.concurrent.TimeUnit.SECONDS));
                assertNull(failure.get());
                assertEquals(0, localMongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first().getInteger("attemptCount"));
                assertEquals(1, localMongo.getCollection("extraction_message_attempts").find(new Document("_id", secondJob)).first().getInteger("attemptCount"));
            } finally { allowConfirmation.countDown(); }
            assertTrue(publishing.get(20, java.util.concurrent.TimeUnit.SECONDS));
            long deadline = System.nanoTime() + Duration.ofSeconds(15).toNanos();
            Document ledger;
            do {
                ledger = localMongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first();
                if (ledger.getInteger("attemptCount") == 1) break;
                Thread.sleep(25);
            } while (System.nanoTime() < deadline);
            assertEquals(1, ledger.getInteger("attemptCount"));
            assertEquals(1L, ledger.getLong("fencingToken"));
            assertEquals(attempt, ledger.getString("reservationId"));
            for (String sourceJob : java.util.List.of(job, secondJob)) {
                String messageId = seenJobs.get(sourceJob);
                assertNotNull(messageId);
                assertEquals(1, redis.opsForStream().pending(stream, group,
                        org.springframework.data.domain.Range.closed(messageId, messageId), 1).size());
            }
            context.close();
            org.mockito.Mockito.clearInvocations(worker, processor);
            var observedMongo = org.mockito.Mockito.spy(localMongo);
            try (var restarted = new org.springframework.context.annotation.AnnotationConfigApplicationContext()) {
                restarted.getEnvironment().getPropertySources().addFirst(new org.springframework.core.env.MapPropertySource("fixture", Map.of(
                        "document.extraction.pending-recovery.enabled", "true", "document.extraction.pending-recovery.group", group,
                        "document.extraction.pending-recovery.consumer", owner, "document.extraction.pending-recovery.delay-ms", "1000",
                        "document.extraction.pending-recovery.min-idle-ms", "1000")));
                restarted.registerBean(StringRedisTemplate.class, () -> redis);
                restarted.registerBean(MongoTemplate.class, () -> observedMongo);
                restarted.registerBean(RedisExtractionWorker.class, () -> worker);
                restarted.registerBean(com.linh.document.services.extraction.impl.DocumentExtractionProcessor.class, () -> processor);
                restarted.register(PendingExtractionRecovery.class);
                restarted.refresh();
                org.mockito.Mockito.verify(observedMongo, org.mockito.Mockito.timeout(15000).atLeastOnce())
                        .getCollection("extraction_message_attempts");
                org.mockito.Mockito.verifyNoInteractions(processor);
                assertEquals(1, localMongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first().getInteger("attemptCount"));
                assertEquals(1L, localMongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first().getLong("fencingToken"));
            }
        } finally {
            allowConfirmation.countDown();
            try {
                try {
                    container.stop();
                } finally {
                    executor.shutdown();
                }
                assertTrue(executor.awaitTermination(10, java.util.concurrent.TimeUnit.SECONDS));
            } finally {
                try {
                    redis.opsForStream().destroyGroup(DocumentContract.INGEST_STREAM, group);
                } finally {
                    localFactory.destroy();
                }
            }
        }
        assertNull(failure.get());
    }

    @Test void unknownMongoConfirmationReconcilesCommittedIntentWithoutRepublishing() {
        String document = UUID.randomUUID().toString();
        String tenant = "retry-unknown-" + document;
        String job = IngestionJobIds.forIdentity(document, 1);
        String attempt = "attempt-" + document;
        String token = "claim-" + document;
        fixture(tenant, document, job, attempt);
        var uncertain = new TransactionTemplate(new MongoTransactionManager(factory)) {
            private int calls;
            @Override public <T> T execute(org.springframework.transaction.support.TransactionCallback<T> callback) {
                T result = super.execute(callback);
                calls++;
                if (calls == 2) {
                    var error = new com.mongodb.MongoException("simulated lost confirmation response");
                    error.addLabel("UnknownTransactionCommitResult");
                    throw error;
                }
                return result;
            }
        };
        var queue = org.mockito.Mockito.spy(new RedisIngestionQueueImpl(redis, new ObjectMapper()));
        var recovering = new PreparedRetryPublisher(mongo, uncertain, queue);
        assertTrue(recovering.publish(tenant, document, 1, job, attempt, token, 60000, 3000));
        Document intent = mongo.getCollection("extraction_publication_intents").find(new Document("_id", job)).first();
        assertEquals("CONFIRMED", intent.getString("retryPublicationState"));
        assertEquals(attempt, intent.getString("retryPublicationId"));
        assertEquals("QUEUED", mongo.getCollection("documents").find(new Document("_id", document)).first().getString("status"));
        assertEquals(0, mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first().getInteger("attemptCount"));
        org.mockito.Mockito.verify(queue, org.mockito.Mockito.times(1)).enqueuePreparedDurably(tenant, document, 1, job, attempt, 3000);
        assertFalse(recovering.publish(tenant, document, 1, job, attempt, "new-" + document, 60000, 3000));
    }

    @Test void transientConfirmationConflictRetriesMongoOnlyWithoutRepublishingRedis() {
        String document = UUID.randomUUID().toString();
        String tenant = "retry-transient-confirm-" + document;
        String job = IngestionJobIds.forIdentity(document, 1);
        String attempt = "attempt-" + document;
        fixture(tenant, document, job, attempt);
        var transientOnce = new TransactionTemplate(new MongoTransactionManager(factory)) {
            private int calls;
            @Override public <T> T execute(org.springframework.transaction.support.TransactionCallback<T> callback) {
                calls++;
                if (calls == 2) {
                    var error = new com.mongodb.MongoException("synthetic confirmation write conflict");
                    error.addLabel("TransientTransactionError");
                    throw error;
                }
                return super.execute(callback);
            }
        };
        var queue = org.mockito.Mockito.spy(new RedisIngestionQueueImpl(redis, new ObjectMapper()));
        var publisher = new PreparedRetryPublisher(mongo, transientOnce, queue);

        assertTrue(publisher.publish(tenant, document, 1, job, attempt, "claim-" + document, 60000, 3000));

        Document intent = mongo.getCollection("extraction_publication_intents").find(new Document("_id", job)).first();
        assertEquals("CONFIRMED", intent.getString("retryPublicationState"));
        assertEquals(attempt, intent.getString("retryPublicationId"));
        assertEquals("QUEUED", mongo.getCollection("documents").find(new Document("_id", document)).first().getString("status"));
        assertEquals(0, mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first().getInteger("attemptCount"));
        org.mockito.Mockito.verify(queue, org.mockito.Mockito.times(1)).enqueuePreparedDurably(tenant, document, 1, job, attempt, 3000);
    }

    @Test void unresolvedMongoConfirmationNeverBecomesConfirmedOrReplays() {
        String document = UUID.randomUUID().toString();
        String tenant = "retry-unresolved-" + document;
        String job = IngestionJobIds.forIdentity(document, 1);
        String attempt = "attempt-" + document;
        fixture(tenant, document, job, attempt);
        var uncertain = new TransactionTemplate(new MongoTransactionManager(factory)) {
            private int calls;
            @Override public <T> T execute(org.springframework.transaction.support.TransactionCallback<T> callback) {
                calls++;
                if (calls == 2) {
                    var error = new com.mongodb.MongoException("simulated unresolved confirmation");
                    error.addLabel("UnknownTransactionCommitResult");
                    throw error;
                }
                return super.execute(callback);
            }
        };
        var queue = org.mockito.Mockito.spy(new RedisIngestionQueueImpl(redis, new ObjectMapper()));
        var recovering = new PreparedRetryPublisher(mongo, uncertain, queue);
        assertThrows(com.mongodb.MongoException.class, () -> recovering.publish(tenant, document, 1, job, attempt,
                "claim-" + document, 60000, 3000));
        assertEquals("RECONCILIATION_REQUIRED", mongo.getCollection("extraction_publication_intents")
                .find(new Document("_id", job)).first().getString("retryPublicationState"));
        assertEquals("RETRY_PENDING", mongo.getCollection("documents").find(new Document("_id", document)).first().getString("status"));
        assertEquals(0, mongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first().getInteger("attemptCount"));
        assertFalse(recovering.publish(tenant, document, 1, job, attempt, "new-" + document, 60000, 3000));
        org.mockito.Mockito.verify(queue, org.mockito.Mockito.times(1)).enqueuePreparedDurably(tenant, document, 1, job, attempt, 3000);
    }

    @Test void automaticPendingRecoveryExtractsSyntheticPdfOnce() throws Exception {
        String endpoint = NativeMinioFixture.endpoint();
        String access = NativeMinioFixture.access();
        String secret = NativeMinioFixture.secret();
        Assumptions.assumeTrue(endpoint != null && access != null && secret != null, "dedicated S3 fixture required");
        assertEquals("127.0.0.1", URI.create(endpoint).getHost());
        String document = UUID.randomUUID().toString();
        String tenant = "pending-pdf-" + document;
        String job = IngestionJobIds.forIdentity(document, 1);
        String attempt = "attempt-" + document;
        String group = "pending-pdf-" + document;
        String owner = "worker-" + document;
        String uri = System.getenv("DOCUMENT_PAGES_TEST_MONGODB_URI").replace("/d03_pages_fixture", "/d03_pending_pdf_" + document.replace("-", ""));
        var localFactory = new SimpleMongoClientDatabaseFactory(uri);
        var localMongo = new MongoTemplate(localFactory);
        var localTransactions = new TransactionTemplate(new MongoTransactionManager(localFactory));
        var restrictedFactory = restrictedWorker("d03-test-worker-" + document, UUID.randomUUID().toString());
        var restrictedRedis = new StringRedisTemplate(restrictedFactory);
        restrictedRedis.afterPropertiesSet();
        assertThrows(RuntimeException.class, () -> restrictedRedis.opsForStream().range(DocumentContract.INGEST_STREAM,
                org.springframework.data.domain.Range.unbounded()));
        assertThrows(RuntimeException.class, () -> restrictedRedis.opsForStream().pending("document-ingestion-dlq", group));
        assertThrows(RuntimeException.class, () -> restrictedRedis.opsForStream().pending("document-extraction-security-quarantine", group));
        var s3 = software.amazon.awssdk.services.s3.S3Client.builder().endpointOverride(URI.create(endpoint))
                .region(software.amazon.awssdk.regions.Region.US_EAST_1)
                .credentialsProvider(software.amazon.awssdk.auth.credentials.StaticCredentialsProvider.create(
                        software.amazon.awssdk.auth.credentials.AwsBasicCredentials.create(access, secret)))
                .serviceConfiguration(software.amazon.awssdk.services.s3.S3Configuration.builder().pathStyleAccessEnabled(true).build()).build();
        String bucket = "d03-pending-pdf-" + document.replace("-", "");
        s3.createBucket(software.amazon.awssdk.services.s3.model.CreateBucketRequest.builder().bucket(bucket).build());
        var afterRedis = new java.util.concurrent.CountDownLatch(1);
        var allowConfirmation = new java.util.concurrent.CountDownLatch(1);
        var delivered = new java.util.concurrent.CountDownLatch(1);
        var failure = new java.util.concurrent.atomic.AtomicReference<Throwable>();
        var executor = java.util.concurrent.Executors.newSingleThreadExecutor();
        org.springframework.data.redis.stream.StreamMessageListenerContainer<String, MapRecord<String, String, String>> container = null;
        try {
            var bytes = new java.io.ByteArrayOutputStream();
            try (var pdf = new org.apache.pdfbox.pdmodel.PDDocument()) {
                var page = new org.apache.pdfbox.pdmodel.PDPage();
                pdf.addPage(page);
                try (var content = new org.apache.pdfbox.pdmodel.PDPageContentStream(pdf, page)) {
                    content.beginText();
                    content.setFont(new org.apache.pdfbox.pdmodel.font.PDType1Font(
                            org.apache.pdfbox.pdmodel.font.Standard14Fonts.FontName.HELVETICA), 12);
                    content.newLineAtOffset(40, 700);
                    content.showText("Synthetic pending recovery");
                    content.endText();
                }
                pdf.save(bytes);
            }
            byte[] pdf = bytes.toByteArray();
            String key = tenant + "/" + document + "/1.pdf";
            String digest = java.util.HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(pdf));
            fixture(localMongo, localTransactions, tenant, document, job, attempt);
            localMongo.getCollection("documents").updateOne(new Document("_id", document), new Document("$set",
                    new Document("storageKey", key).append("byteSize", pdf.length).append("checksumSha256", digest)));
            var storage = org.mockito.Mockito.spy(new com.linh.document.services.storage.impl.S3DocumentObjectStoreImpl(s3, bucket));
            storage.put(key, pdf);
            var configuration = new com.linh.document.configuration.MongoPersistenceConfiguration();
            var durable = configuration.documentTransactions(configuration.documentTransactionManager(localFactory));
            var documents = new com.linh.document.repository.DocumentsRepository(localMongo, durable);
            var pages = new com.linh.document.repository.ExtractedPagesRepository(localMongo);
            pages.initializeIndexes();
            var reservations = new ExtractionReservationService(localMongo, durable);
            var worker = new RedisExtractionWorker(new ExtractionAttemptsRepository(localMongo), reservations,
                    new ObjectMapper(), new ExtractionMessageAuditRepository(localMongo));
            var processor = new com.linh.document.services.extraction.impl.DocumentExtractionProcessor(documents, reservations,
                    storage, new com.linh.document.services.extraction.impl.PdfBoxTextExtractor(),
                    new com.linh.document.services.extraction.impl.ExtractionCommitService(localMongo, durable, pages),
                    1048576, new ExtractionMessageAuditRepository(localMongo));
            var queue = org.mockito.Mockito.spy(new RedisIngestionQueueImpl(redis, new ObjectMapper()));
            org.mockito.Mockito.doAnswer(call -> {
                boolean ok = (boolean) call.callRealMethod();
                afterRedis.countDown();
                if (!allowConfirmation.await(30, java.util.concurrent.TimeUnit.SECONDS)) throw new IllegalStateException("confirmation barrier timeout");
                return ok;
            }).when(queue).enqueuePreparedDurably(tenant, document, 1, job, attempt, 3000);
            var localPublisher = new PreparedRetryPublisher(localMongo, durable, queue);
            String stream = DocumentContract.INGEST_STREAM;
            redis.opsForStream().add(MapRecord.create(stream, Map.of("payload", "bootstrap")));
            redis.opsForStream().createGroup(stream, ReadOffset.latest(), group);
            var options = org.springframework.data.redis.stream.StreamMessageListenerContainer.StreamMessageListenerContainerOptions.builder()
                    .pollTimeout(Duration.ofMillis(100)).executor(executor).errorHandler(error -> failure.compareAndSet(null, error))
                    .serializer(new org.springframework.data.redis.serializer.StringRedisSerializer()).build();
            container = org.springframework.data.redis.stream.StreamMessageListenerContainer.create(redisFactory, options);
            var listener = new RedisExtractionStreamListener(worker, processor, group, owner);
            container.receive(Consumer.from(group, owner), StreamOffset.create(stream, ReadOffset.lastConsumed()), message -> {
                try { listener.onMessage(message); } catch (Throwable error) { failure.compareAndSet(null, error); }
                finally { delivered.countDown(); }
            });
            try (var pool = java.util.concurrent.Executors.newSingleThreadExecutor();
                    var context = new org.springframework.context.annotation.AnnotationConfigApplicationContext()) {
                context.getEnvironment().getPropertySources().addFirst(new org.springframework.core.env.MapPropertySource("fixture", Map.of(
                        "document.extraction.pending-recovery.enabled", "true", "document.extraction.pending-recovery.group", group,
                        "document.extraction.pending-recovery.consumer", owner, "document.extraction.pending-recovery.delay-ms", "1000",
                        "document.extraction.pending-recovery.min-idle-ms", "1000")));
                context.registerBean(StringRedisTemplate.class, () -> restrictedRedis);
                context.registerBean(MongoTemplate.class, () -> localMongo);
                context.registerBean(RedisExtractionWorker.class, () -> worker);
                context.registerBean(com.linh.document.services.extraction.impl.DocumentExtractionProcessor.class, () -> processor);
                context.register(PendingExtractionRecovery.class);
                context.refresh();
                container.start();
                var publishing = pool.submit(() -> localPublisher.publish(tenant, document, 1, job, attempt, "claim-" + document, 60000, 3000));
                try {
                    assertTrue(afterRedis.await(20, java.util.concurrent.TimeUnit.SECONDS));
                    assertTrue(delivered.await(20, java.util.concurrent.TimeUnit.SECONDS));
                    assertNull(failure.get());
                    assertEquals(0, localMongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first().getInteger("attemptCount"));
                    assertEquals(0, localMongo.getCollection("extracted_pages").countDocuments(new Document("documentId", document)));
                    org.mockito.Mockito.verify(storage, org.mockito.Mockito.never()).get(org.mockito.ArgumentMatchers.anyString(),
                            org.mockito.ArgumentMatchers.anyLong(), org.mockito.ArgumentMatchers.anyLong());
                } finally { allowConfirmation.countDown(); }
                assertTrue(publishing.get(20, java.util.concurrent.TimeUnit.SECONDS));
                long deadline = System.nanoTime() + Duration.ofSeconds(20).toNanos();
                Document ledger;
                do {
                    ledger = localMongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first();
                    if ("EXTRACTED".equals(ledger.getString("state"))) break;
                    Thread.sleep(25);
                } while (System.nanoTime() < deadline);
                assertEquals("EXTRACTED", ledger.getString("state"));
                assertEquals(1, ledger.getInteger("attemptCount"));
                assertEquals(1L, ledger.getLong("fencingToken"));
                Document savedPage = localMongo.getCollection("extracted_pages").find(new Document("documentId", document)).first();
                assertNotNull(savedPage);
                assertEquals(tenant, savedPage.getString("tenantId"));
                assertEquals(1, savedPage.getInteger("documentVersion"));
                assertEquals(1, savedPage.getInteger("pageNumber"));
                assertEquals("Synthetic pending recovery", savedPage.getString("extractedText"));
                assertEquals(1, localMongo.getCollection("extracted_pages").countDocuments(new Document("documentId", document)));
                assertEquals("PROCESSING", localMongo.getCollection("documents").find(new Document("_id", document)).first().getString("status"));
                assertEquals(1, redis.opsForStream().pending(stream, group).getTotalPendingMessages());
                org.mockito.Mockito.verify(storage, org.mockito.Mockito.times(1)).get(key, pdf.length, 1048576);
            }
        } finally {
            allowConfirmation.countDown();
            if (container != null) container.stop();
            executor.shutdown();
            assertTrue(executor.awaitTermination(10, java.util.concurrent.TimeUnit.SECONDS));
            s3.close();
            restrictedFactory.destroy();
            localFactory.destroy();
        }
        assertNull(failure.get());
    }

    @Test void restartedDispatcherMarksOnlyExpiredClaimsUnresolvedWithoutReplay() throws Exception {
        String document = UUID.randomUUID().toString();
        String tenant = "expired-claim-" + document;
        String job = IngestionJobIds.forIdentity(document, 1);
        String attempt = "attempt-" + document;
        String other = UUID.randomUUID().toString();
        String otherJob = IngestionJobIds.forIdentity(other, 1);
        String otherAttempt = "attempt-" + other;
        String uri = System.getenv("DOCUMENT_PAGES_TEST_MONGODB_URI").replace("/d03_pages_fixture", "/d03_claim_recovery_" + document.replace("-", ""));
        var localFactory = new SimpleMongoClientDatabaseFactory(uri);
        var localMongo = new MongoTemplate(localFactory);
        var localTransactions = new TransactionTemplate(new MongoTransactionManager(localFactory));
        fixture(localMongo, localTransactions, tenant, document, job, attempt);
        fixture(localMongo, localTransactions, tenant, other, otherJob, otherAttempt);
        localMongo.getCollection("extraction_publication_intents").updateOne(new Document("_id", job), new Document("$set",
                new Document("retryPublicationState", "CLAIMED").append("retryClaimToken", "expired-token")
                        .append("retryPublicationId", attempt).append("retryLeaseUntil", new java.util.Date(0))));
        localMongo.getCollection("extraction_publication_intents").updateOne(new Document("_id", otherJob), new Document("$set",
                new Document("retryPublicationState", "CLAIMED").append("retryClaimToken", "active-token")
                        .append("retryPublicationId", otherAttempt).append("retryLeaseUntil", new java.util.Date(System.currentTimeMillis() + 600000))));
        var queue = org.mockito.Mockito.spy(new RedisIngestionQueueImpl(redis, new ObjectMapper()));
        var localPublisher = new PreparedRetryPublisher(localMongo, localTransactions, queue);
        try (var context = new org.springframework.context.annotation.AnnotationConfigApplicationContext()) {
            context.getEnvironment().getPropertySources().addFirst(new org.springframework.core.env.MapPropertySource("fixture", Map.of(
                    "document.prepared-retry.dispatch.enabled", "true", "document.prepared-retry.dispatch.delay-ms", "1000")));
            context.registerBean(MongoTemplate.class, () -> localMongo);
            context.registerBean(PreparedRetryPublisher.class, () -> localPublisher);
            context.register(PreparedRetryDispatcher.class);
            context.refresh();
            long deadline = System.nanoTime() + Duration.ofSeconds(15).toNanos();
            Document intent;
            do {
                intent = localMongo.getCollection("extraction_publication_intents").find(new Document("_id", job)).first();
                if ("RECONCILIATION_REQUIRED".equals(intent.getString("retryPublicationState"))) break;
                Thread.sleep(25);
            } while (System.nanoTime() < deadline);
            assertEquals("RECONCILIATION_REQUIRED", intent.getString("retryPublicationState"));
            assertEquals(attempt, intent.getString("retryPublicationId"));
            assertEquals("CLAIMED", localMongo.getCollection("extraction_publication_intents").find(new Document("_id", otherJob)).first()
                    .getString("retryPublicationState"));
            assertEquals(0, localMongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first().getInteger("attemptCount"));
            assertFalse(localPublisher.publish(tenant, document, 1, job, attempt, "new-token", 60000, 3000));
            org.mockito.Mockito.verifyNoInteractions(queue);
        } finally { localFactory.destroy(); }
    }

    @Test void replacedClaimCannotBeOverwrittenByExpiredRecoveryScan() throws Exception {
        String document = UUID.randomUUID().toString();
        String tenant = "claim-race-" + document;
        String job = IngestionJobIds.forIdentity(document, 1);
        String attempt = "attempt-" + document;
        String uri = System.getenv("DOCUMENT_PAGES_TEST_MONGODB_URI").replace("/d03_pages_fixture", "/d03_claim_race_" + document.replace("-", ""));
        var localFactory = new SimpleMongoClientDatabaseFactory(uri);
        var localMongo = new MongoTemplate(localFactory);
        var localTransactions = new TransactionTemplate(new MongoTransactionManager(localFactory));
        fixture(localMongo, localTransactions, tenant, document, job, attempt);
        localMongo.getCollection("extraction_publication_intents").updateOne(new Document("_id", job), new Document("$set",
                new Document("retryPublicationState", "CLAIMED").append("retryClaimToken", "old-token")
                        .append("retryPublicationId", attempt).append("retryLeaseUntil", new java.util.Date(0))));
        var beforeWrite = new java.util.concurrent.CountDownLatch(1);
        var release = new java.util.concurrent.CountDownLatch(1);
        var afterWrite = new java.util.concurrent.CountDownLatch(1);
        var first = new java.util.concurrent.atomic.AtomicBoolean(true);
        var observed = org.mockito.Mockito.spy(localMongo);
        var collection = org.mockito.Mockito.spy(localMongo.getCollection("extraction_publication_intents"));
        org.mockito.Mockito.doReturn(collection).when(observed).getCollection("extraction_publication_intents");
        org.mockito.Mockito.doReturn(collection).when(collection).withReadConcern(org.mockito.ArgumentMatchers.any());
        org.mockito.Mockito.doReturn(collection).when(collection).withWriteConcern(org.mockito.ArgumentMatchers.any());
        org.mockito.Mockito.doAnswer(call -> {
            if (first.compareAndSet(true, false)) {
                beforeWrite.countDown();
                if (!release.await(20, java.util.concurrent.TimeUnit.SECONDS)) throw new IllegalStateException("claim barrier timeout");
            }
            try { return call.callRealMethod(); } finally { afterWrite.countDown(); }
        }).when(collection).updateOne(org.mockito.ArgumentMatchers.any(org.bson.conversions.Bson.class),
                org.mockito.ArgumentMatchers.any(org.bson.conversions.Bson.class));
        var queue = org.mockito.Mockito.spy(new RedisIngestionQueueImpl(redis, new ObjectMapper()));
        var localPublisher = new PreparedRetryPublisher(localMongo, localTransactions, queue);
        try (var context = new org.springframework.context.annotation.AnnotationConfigApplicationContext()) {
            context.getEnvironment().getPropertySources().addFirst(new org.springframework.core.env.MapPropertySource("fixture", Map.of(
                    "document.prepared-retry.dispatch.enabled", "true", "document.prepared-retry.dispatch.delay-ms", "1000")));
            context.registerBean(MongoTemplate.class, () -> observed);
            context.registerBean(PreparedRetryPublisher.class, () -> localPublisher);
            context.register(PreparedRetryDispatcher.class);
            context.refresh();
            try {
                assertTrue(beforeWrite.await(20, java.util.concurrent.TimeUnit.SECONDS));
                assertEquals(1, localMongo.getCollection("extraction_publication_intents").updateOne(new Document("_id", job),
                        new Document("$set", new Document("retryClaimToken", "new-token")
                                .append("retryLeaseUntil", new java.util.Date(System.currentTimeMillis() + 600000)))).getModifiedCount());
            } finally { release.countDown(); }
            assertTrue(afterWrite.await(20, java.util.concurrent.TimeUnit.SECONDS));
            Document intent = localMongo.getCollection("extraction_publication_intents").find(new Document("_id", job)).first();
            assertEquals("CLAIMED", intent.getString("retryPublicationState"));
            assertEquals("new-token", intent.getString("retryClaimToken"));
            assertEquals(0, localMongo.getCollection("extraction_message_attempts").find(new Document("_id", job)).first().getInteger("attemptCount"));
            org.mockito.Mockito.verifyNoInteractions(queue);
        } finally { release.countDown(); localFactory.destroy(); }
    }

    private static LettuceConnectionFactory restrictedWorker(String user, String password) {
        try (var connection = redisFactory.getConnection()) {
            String[] arguments = {"SETUSER", user, "on", "resetpass", ">" + password, "resetkeys", "resetchannels",
                    "-@all", "+ping", "+hello", "+client|setinfo", "+xpending", "+xreadgroup",
                    "%RW~" + DocumentContract.INGEST_STREAM};
            byte[][] encoded = new byte[arguments.length][];
            for (int index = 0; index < arguments.length; index++) encoded[index] = arguments[index].getBytes(java.nio.charset.StandardCharsets.UTF_8);
            connection.execute("ACL", encoded);
        }
        var configuration = new RedisStandaloneConfiguration("127.0.0.1", Integer.parseInt(System.getenv("P03_REDIS_PORT")));
        configuration.setUsername(user);
        configuration.setPassword(org.springframework.data.redis.connection.RedisPassword.of(password));
        var client = LettuceClientConfiguration.builder().clientOptions(ClientOptions.builder().autoReconnect(false).build()).build();
        var result = new LettuceConnectionFactory(configuration, client);
        result.setShareNativeConnection(false);
        result.afterPropertiesSet();
        return result;
    }

    private static LettuceConnectionFactory redisFactory(String port) {
        var configuration = new RedisStandaloneConfiguration("127.0.0.1", Integer.parseInt(port));
        var client = LettuceClientConfiguration.builder().clientOptions(ClientOptions.builder().autoReconnect(false).build()).build();
        var result = new LettuceConnectionFactory(configuration, client);
        result.setShareNativeConnection(false);
        result.afterPropertiesSet();
        return result;
    }

    private void fixture(String tenant, String document, String job, String attempt) {
        fixture(mongo, transactions, tenant, document, job, attempt);
    }

    private void fixture(MongoTemplate mongo, TransactionTemplate transactions, String tenant, String document, String job, String attempt) {
        mongo.getCollection("documents").insertOne(new Document("_id", document).append("tenantId", tenant)
                .append("documentVersion", 1).append("status", "FAILED"));
        mongo.getCollection("ingestion_jobs").insertOne(new Document("_id", job).append("tenantId", tenant)
                .append("documentId", document).append("documentVersion", 1).append("status", "FAILED"));
        mongo.getCollection("extraction_message_attempts").insertOne(new Document("_id", job).append("tenantId", tenant)
                .append("documentId", document).append("documentVersion", 1).append("registration", "D03_REGISTERED")
                .append("state", "REGISTERED").append("attemptCount", 0).append("fencingToken", 0L));
        mongo.getCollection("extraction_publication_intents").insertOne(new Document("_id", job).append("tenantId", tenant)
                .append("documentId", document).append("documentVersion", 1).append("state", "CONFIRMED"));
        assertTrue(new PreparedAttemptService(mongo, transactions).prepare(tenant, document, 1, job, attempt, "actor", "key"));
        mongo.getCollection("documents").updateOne(new Document("_id", document), new Document("$set",
                new Document("status", "RETRY_PENDING").append("currentAttemptId", attempt)));
        mongo.getCollection("ingestion_jobs").updateOne(new Document("_id", job), new Document("$set",
                new Document("status", "RETRY_PENDING").append("currentAttemptId", attempt)));
    }
}
