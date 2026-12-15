package com.linh.document.services.queue.impl;

import static org.junit.jupiter.api.Assertions.*;
import static org.awaitility.Awaitility.await;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.linh.document.constants.DocumentContract;
import com.linh.document.entity.Documents;
import com.linh.document.repository.DocumentsRepository;
import com.linh.document.repository.ExtractedPagesRepository;
import com.linh.document.repository.ExtractionAttemptsRepository;
import com.linh.document.repository.ExtractionMessageAuditRepository;
import com.linh.document.repository.IngestionPublicationClaims;
import com.linh.document.services.extraction.impl.DocumentExtractionProcessor;
import com.linh.document.services.extraction.impl.ExtractionCommitService;
import com.linh.document.services.extraction.impl.ExtractionReservationService;
import com.linh.document.services.extraction.impl.PdfBoxTextExtractor;
import com.linh.document.services.extraction.impl.PreparedAttemptService;
import com.linh.document.services.queue.impl.RedisExtractionWorker;
import com.linh.document.services.queue.impl.RedisIngestionQueueImpl;
import com.linh.document.services.storage.impl.S3DocumentObjectStoreImpl;
import com.linh.document.utils.IngestionJobIds;
import java.io.ByteArrayOutputStream;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import org.bson.Document;
import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.Test;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.core.env.MapPropertySource;
import org.springframework.data.mongodb.MongoTransactionManager;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.SimpleMongoClientDatabaseFactory;
import org.springframework.data.redis.connection.stream.Consumer;
import org.springframework.data.redis.connection.stream.MapRecord;
import org.springframework.data.redis.connection.stream.ReadOffset;
import org.springframework.data.redis.connection.stream.StreamOffset;
import org.springframework.data.redis.connection.lettuce.LettuceConnectionFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.connection.lettuce.LettuceClientConfiguration;
import org.springframework.data.redis.stream.StreamMessageListenerContainer;
import org.springframework.data.redis.serializer.StringRedisSerializer;
import org.springframework.transaction.support.TransactionTemplate;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.core.retry.RetryPolicy;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.S3Configuration;
import software.amazon.awssdk.services.s3.model.CreateBucketRequest;
import software.amazon.awssdk.services.s3.model.PutObjectRequest;

/** Real dependency-outage-to-automatic-retry path in isolated D03 sandboxes. */
class AutomaticStorageRetryIntegrationTest {
    @org.junit.jupiter.api.BeforeAll
    static void startNativeMinio() throws Exception {
        NativeMinioFixture.start();
    }

    @org.junit.jupiter.api.AfterAll
    static void stopNativeMinio() throws Exception {
        NativeMinioFixture.stop();
    }

    private static final String SANDBOX_CONTAINER = "d03-c01-s3";
    private static final String SANDBOX_LABEL = "c01";
    private static final long SANDBOX_REDIS_AOF_TIMEOUT_MS = 3000;

    @Test
    void minioOutageAutomaticallyRetriesThroughRedisListenerToMongoPages() throws Exception {
        String mongoUri = System.getenv("DOCUMENT_PAGES_TEST_MONGODB_URI");
        String redisPort = System.getenv("P03_REDIS_PORT");
        String endpoint = NativeMinioFixture.endpoint();
        String accessKey = NativeMinioFixture.access();
        String secretKey = NativeMinioFixture.secret();
        Assumptions.assumeTrue(mongoUri != null && redisPort != null && endpoint != null
                && accessKey != null && secretKey != null, "Dedicated D03 MongoDB, Redis and S3 fixtures required");
        URI mongoAddress = URI.create(mongoUri);
        URI s3Address = URI.create(endpoint);
        assertEquals("127.0.0.1", mongoAddress.getHost());
        assertEquals("127.0.0.1", s3Address.getHost());
        assertEquals("/d03_pages_fixture", mongoAddress.getPath());
        assertEquals(NativeMinioFixture.port(), s3Address.getPort());
        verifySandboxContainer();

        String database = "d03_retry_flow_" + UUID.randomUUID().toString().replace("-", "");
        String isolatedUri = mongoUri.replace("/d03_pages_fixture", "/" + database);
        assertNotEquals(mongoUri, isolatedUri);
        var mongoFactory = new SimpleMongoClientDatabaseFactory(isolatedUri);
        var mongo = new MongoTemplate(mongoFactory);
        var transactionManager = new MongoTransactionManager(mongoFactory);
        var transactions = new TransactionTemplate(transactionManager);
        var redisFactory = retryRedisFactory(redisPort);
        var redis = new StringRedisTemplate(redisFactory);
        redis.afterPropertiesSet();
        String documentId = UUID.randomUUID().toString();
        String tenantId = "d03-auto-retry-" + documentId;
        String jobId = IngestionJobIds.forIdentity(documentId, 1);
        String group = "d03-auto-retry-" + documentId;
        String owner = "d03-worker-" + documentId;
        String bucket = "d03-auto-retry-" + UUID.randomUUID().toString().replace("-", "");
        String objectKey = tenantId + "/" + documentId + "/1.pdf";
        byte[] pdf = syntheticPdf("Recovered after storage outage");
        String checksum = java.util.HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(pdf));
        var s3Stopped = new java.util.concurrent.atomic.AtomicBoolean();
        S3Client uploadClient = s3Client(s3Address, accessKey, secretKey, false);
        S3Client workerClient = null;
        var listenerExecutor = Executors.newSingleThreadExecutor();
        var listenerStop = new java.util.concurrent.atomic.AtomicReference<Runnable>();
        var firstFailure = new CountDownLatch(1);
        var secondReadStopped = new CountDownLatch(1);
        var listenerTransportErrors = new AtomicInteger();
        var publicationFailure = new java.util.concurrent.atomic.AtomicReference<RuntimeException>();
        var storage = new AtomicInteger();
        try {
            uploadClient.createBucket(CreateBucketRequest.builder().bucket(bucket).build());
            uploadClient.putObject(PutObjectRequest.builder().bucket(bucket).key(objectKey)
                    .contentType("application/pdf").build(), software.amazon.awssdk.core.sync.RequestBody.fromBytes(pdf));
            redis.opsForStream().add(MapRecord.create(DocumentContract.INGEST_STREAM, Map.of("payload", "sandbox-bootstrap")));
            redis.opsForStream().createGroup(DocumentContract.INGEST_STREAM, ReadOffset.latest(), group);

            var pages = new ExtractedPagesRepository(mongo);
            pages.initializeIndexes();
            var documents = new DocumentsRepository(mongo, transactions);
            var reservations = new ExtractionReservationService(mongo, transactions);
            var audit = new ExtractionMessageAuditRepository(mongo);
            var attempts = new ExtractionAttemptsRepository(mongo);
            workerClient = s3Client(s3Address, accessKey, secretKey, true);
            var initialPublisher = new IngestionIntentPublisher(attempts, new IngestionPublicationClaims(mongo),
                    new RedisIngestionQueueImpl(redis, new ObjectMapper()));
            var input = new Documents(documentId, tenantId, "course", "uploader", documentId,
                    "synthetic.pdf", pdf.length, checksum, objectKey, "COURSE", "UPLOADED", 1,
                    null, null, null, null);
            var uploaded = documents.createIfAbsent(input);
            assertNotNull(attempts.findVerified(tenantId, documentId, 1, jobId).orElse(null));
            documents.markQueued(uploaded);

            var workerOptions = StreamMessageListenerContainer.StreamMessageListenerContainerOptions.builder()
                    .pollTimeout(Duration.ofMillis(100)).executor(listenerExecutor)
                    .errorHandler(error -> listenerTransportErrors.incrementAndGet())
                    .serializer(new StringRedisSerializer()).build();
            var listenerContainer = StreamMessageListenerContainer.create(redisFactory, workerOptions);
            listenerStop.set(listenerContainer::stop);
            var processor = new DocumentExtractionProcessor(documents, reservations,
                    new CountingS3Store(workerClient, bucket, storage, () -> {
                        try {
                            stopSandboxContainer();
                            s3Stopped.set(true);
                            secondReadStopped.countDown();
                        } catch (Exception error) {
                            throw new IllegalStateException("Unable to inject second MinIO outage", error);
                        }
                    }), new PdfBoxTextExtractor(),
                    new ExtractionCommitService(mongo, transactions, pages), 1048576, audit);
            var worker = new RedisExtractionWorker(attempts, reservations, new ObjectMapper(), audit);
            var listener = new RedisExtractionStreamListener(worker, processor, group, owner);
            listenerContainer.receive(Consumer.from(group, owner),
                    StreamOffset.create(DocumentContract.INGEST_STREAM, ReadOffset.lastConsumed()), message -> {
                        try {
                            listener.onMessage(message);
                        } catch (RuntimeException error) {
                            firstFailure.countDown();
                        }
                    });

            s3Stopped.set(true);
            stopSandboxContainer();
            listenerContainer.start();
            assertTrue(initialPublisher.publish(uploaded, 60000), "initial durable publication must be confirmed");
            assertTrue(firstFailure.await(15, TimeUnit.SECONDS), "first storage read must fail while MinIO is stopped");
            Document failedLedger = mongo.getCollection(ExtractionAttemptsRepository.COLLECTION)
                    .find(new Document("_id", jobId)).first();
            assertEquals("RETRY_WAIT", failedLedger.getString("state"));
            assertEquals(1, failedLedger.getInteger("attemptCount"));
            assertEquals(1L, failedLedger.getLong("fencingToken"));
            assertEquals("STORAGE_CONNECTION_UNAVAILABLE", failedLedger.getString("retryFailureReason"));
            assertNotNull(mongo.getCollection("extraction_message_audit")
                    .find(new Document("tenantId", tenantId).append("jobId", jobId)
                            .append("retryDecisions.outcome", "RETRY_WAIT")).first());
            assertEquals(1, redis.opsForStream().pending(DocumentContract.INGEST_STREAM, group).getTotalPendingMessages());

            startSandboxContainer();
            s3Stopped.set(false);
            await().atMost(Duration.ofSeconds(20)).pollInterval(Duration.ofMillis(200)).until(() -> {
                try {
                    uploadClient.headBucket(r -> r.bucket(bucket));
                    return true;
                } catch (RuntimeException unavailable) { return false; }
            });

            var retryPublisher = org.mockito.Mockito.spy(new PreparedRetryPublisher(mongo, transactions,
                    new RedisIngestionQueueImpl(redis, new ObjectMapper())));
            org.mockito.Mockito.doAnswer(call -> {
                try { return call.callRealMethod(); }
                catch (RuntimeException error) { publicationFailure.compareAndSet(null, error); throw error; }
            }).when(retryPublisher).publish(org.mockito.ArgumentMatchers.anyString(), org.mockito.ArgumentMatchers.anyString(),
                    org.mockito.ArgumentMatchers.anyInt(), org.mockito.ArgumentMatchers.anyString(),
                    org.mockito.ArgumentMatchers.anyString(), org.mockito.ArgumentMatchers.anyString(),
                    org.mockito.ArgumentMatchers.anyLong(), org.mockito.ArgumentMatchers.anyLong());
            try (var runtime = new AnnotationConfigApplicationContext()) {
                runtime.getEnvironment().getPropertySources().addFirst(new MapPropertySource("d03-sandbox", Map.ofEntries(
                        Map.entry("document.extraction.recovery.enabled", "true"),
                        Map.entry("document.extraction.recovery.delay-ms", "1000"),
                        Map.entry("document.prepared-retry.dispatch.enabled", "true"),
                        Map.entry("document.prepared-retry.dispatch.delay-ms", "1000"),
                        Map.entry("document.prepared-retry.dispatch.lease-ms", "60000"),
                        Map.entry("document.prepared-retry.dispatch.aof-timeout-ms", "3000"),
                        Map.entry("document.extraction.pending-recovery.enabled", "true"),
                        Map.entry("document.extraction.pending-recovery.group", group),
                        Map.entry("document.extraction.pending-recovery.consumer", owner),
                        Map.entry("document.extraction.pending-recovery.delay-ms", "1000"),
                        Map.entry("document.extraction.pending-recovery.min-idle-ms", "1000"))));
                runtime.registerBean(MongoTemplate.class, () -> mongo);
                runtime.registerBean(DocumentExtractionProcessor.class, () -> processor);
                runtime.registerBean(PreparedAttemptService.class, () -> new PreparedAttemptService(mongo, transactions));
                runtime.registerBean(ExtractionReservationService.class, () -> reservations);
                runtime.registerBean(PreparedRetryPublisher.class, () -> retryPublisher);
                runtime.registerBean(StringRedisTemplate.class, () -> redis);
                runtime.registerBean(RedisExtractionWorker.class, () -> worker);
                runtime.register(Class.forName("com.linh.document.services.queue.impl.PendingExtractionRecovery"));
                runtime.register(PreparedRetryDispatcher.class);
                runtime.register(Class.forName("com.linh.document.services.extraction.impl.PreparedRecoveryScheduler"));
                runtime.refresh();
                assertTrue(runtime.containsBean("pendingExtractionRecovery"), "pending recovery must be active in the sandbox context");
                assertTrue(secondReadStopped.await(45, TimeUnit.SECONDS), "second real storage read must stop MinIO");
                await().atMost(Duration.ofSeconds(10)).untilAsserted(() -> {
                    Document ledger = mongo.getCollection(ExtractionAttemptsRepository.COLLECTION)
                            .find(new Document("_id", jobId)).first();
                    assertEquals("RETRY_WAIT", ledger.getString("state"));
                    assertEquals(2, ledger.getInteger("attemptCount"));
                });
                Document secondFailureLedger = mongo.getCollection(ExtractionAttemptsRepository.COLLECTION)
                        .find(new Document("_id", jobId)).first();
                assertEquals("RETRY_WAIT", secondFailureLedger.getString("state"));
                assertEquals(2, secondFailureLedger.getInteger("attemptCount"));
                assertEquals(2L, secondFailureLedger.getLong("fencingToken"));
                assertEquals(15000L, secondFailureLedger.getDate("nextEligibleAt").getTime()
                        - secondFailureLedger.getDate("retryDecisionAt").getTime());
                startSandboxContainer();
                s3Stopped.set(false);
                await().atMost(Duration.ofSeconds(20)).pollInterval(Duration.ofMillis(200)).until(() -> {
                    try {
                        uploadClient.headBucket(r -> r.bucket(bucket));
                        return true;
                    } catch (RuntimeException unavailable) { return false; }
                });
                await().atMost(Duration.ofSeconds(60)).pollInterval(Duration.ofMillis(100)).until(() -> {
                    Document current = mongo.getCollection(ExtractionAttemptsRepository.COLLECTION)
                            .find(new Document("_id", jobId)).first();
                    return current != null && "EXTRACTED".equals(current.getString("state"))
                            && mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", documentId)) == 1;
                });
                Document observed = mongo.getCollection(ExtractionAttemptsRepository.COLLECTION).find(new Document("_id", jobId)).first();
                assertEquals("EXTRACTED", observed.getString("state"), "scheduler, dispatcher and pending recovery must retry through the Redis listener; state="
                        + observed.getString("state") + ", attempts=" + observed.getInteger("attemptCount")
                        + ", prepared=" + observed.getString("preparedAttemptId") + ", retryPublication="
                        + mongo.getCollection("extraction_publication_intents").find(new Document("_id", jobId)).first()
                                .getString("retryPublicationState") + ", publisherFailure=" + publicationFailure.get());
            } finally {
                listenerContainer.stop();
                listenerStop.set(null);
            }

            Document finalLedger = mongo.getCollection(ExtractionAttemptsRepository.COLLECTION).find(new Document("_id", jobId)).first();
            Document savedDocument = mongo.getCollection("documents").find(new Document("_id", documentId)).first();
            Document savedPage = mongo.getCollection("extracted_pages").find(new Document("documentId", documentId)).first();
            Document intent = mongo.getCollection("extraction_publication_intents").find(new Document("_id", jobId)).first();
            assertEquals("EXTRACTED", finalLedger.getString("state"));
            assertEquals(3, finalLedger.getInteger("attemptCount"));
            assertEquals(3L, finalLedger.getLong("fencingToken"));
            assertNotEquals(finalLedger.getString("retryFailureReservationId"), finalLedger.getString("reservationId"));
            assertEquals("PROCESSING", savedDocument.getString("status"));
            assertEquals(1, savedDocument.getInteger("pageCount"));
            assertEquals("Recovered after storage outage", savedPage.getString("extractedText"));
            assertEquals(tenantId, savedPage.getString("tenantId"));
            assertEquals(1, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", documentId)));
            assertEquals("CONFIRMED", intent.getString("retryPublicationState"));
            assertEquals(1, mongo.getCollection("extraction_message_audit").countDocuments(
                    new Document("jobId", jobId).append("reservationId", finalLedger.getString("reservationId"))));
            assertEquals(3, redis.opsForStream().pending(DocumentContract.INGEST_STREAM, group).getTotalPendingMessages());
            assertEquals(3, storage.get(), "storage is read for two real outages and one successful retry");
            assertEquals(0, listenerTransportErrors.get());
        } finally {
            Runnable stop = listenerStop.getAndSet(null);
            if (stop != null) stop.run();
            if (s3Stopped.get()) {
                startSandboxContainer();
                await().atMost(Duration.ofSeconds(20)).pollInterval(Duration.ofMillis(200)).until(() -> {
                    try {
                        uploadClient.headBucket(r -> r.bucket(bucket));
                        return true;
                    } catch (RuntimeException unavailable) {
                        return false;
                    }
                });
                s3Stopped.set(false);
            }
            if (workerClient != null) workerClient.close();
            uploadClient.close();
            listenerExecutor.shutdownNow();
            redisFactory.destroy();
            mongoFactory.destroy();
        }
    }

    private static void verifySandboxContainer() throws Exception {
        if (NativeMinioFixture.enabled()) {
            assertTrue(NativeMinioFixture.ready());
            return;
        }
        String actual = docker("inspect", "--format", "{{.State.Running}} {{json .Config.Labels}}", SANDBOX_CONTAINER);
        assertTrue(actual.startsWith("true "));
        assertTrue(actual.contains("\"d03-sandbox\":\"" + SANDBOX_LABEL + "\""));
    }

    private static void stopSandboxContainer() throws Exception {
        if (NativeMinioFixture.enabled()) {
            NativeMinioFixture.stop();
            assertFalse(NativeMinioFixture.ready());
            return;
        }
        docker("stop", "--timeout=2", SANDBOX_CONTAINER);
        assertTrue(docker("inspect", "--format", "{{.State.Running}}", SANDBOX_CONTAINER).contains("false"));
    }

    private static void startSandboxContainer() throws Exception {
        if (NativeMinioFixture.enabled()) {
            NativeMinioFixture.start();
            assertTrue(NativeMinioFixture.ready());
            return;
        }
        docker("start", SANDBOX_CONTAINER);
        assertTrue(docker("inspect", "--format", "{{.State.Running}}", SANDBOX_CONTAINER).contains("true"));
    }

    private static String docker(String... arguments) throws Exception {
        var command = new java.util.ArrayList<String>();
        command.add("docker");
        command.addAll(java.util.List.of(arguments));
        var process = new ProcessBuilder(command).redirectErrorStream(true).start();
        if (!process.waitFor(15, TimeUnit.SECONDS)) {
            process.destroyForcibly();
            process.waitFor(5, TimeUnit.SECONDS);
            throw new IllegalStateException("D03 sandbox Docker command timed out");
        }
        byte[] output = process.getInputStream().readAllBytes();
        String result = new String(output, StandardCharsets.UTF_8);
        if (process.exitValue() != 0) throw new IllegalStateException("D03 sandbox Docker operation failed: " + result);
        return result;
    }

    private static S3Client s3Client(URI endpoint, String access, String secret, boolean shortTimeout) {
        var builder = S3Client.builder().endpointOverride(endpoint).region(Region.US_EAST_1)
                .credentialsProvider(StaticCredentialsProvider.create(AwsBasicCredentials.create(access, secret)))
                .serviceConfiguration(S3Configuration.builder().pathStyleAccessEnabled(true).build())
                .overrideConfiguration(config -> config.retryPolicy(RetryPolicy.none())
                        .apiCallTimeout(Duration.ofSeconds(shortTimeout ? 4 : 10))
                        .apiCallAttemptTimeout(Duration.ofSeconds(shortTimeout ? 3 : 8)));
        return builder.build();
    }

    private static LettuceConnectionFactory retryRedisFactory(String port) {
        var configuration = new org.springframework.data.redis.connection.RedisStandaloneConfiguration("127.0.0.1", Integer.parseInt(port));
        var options = io.lettuce.core.ClientOptions.builder().autoReconnect(false).build();
        var client = LettuceClientConfiguration.builder().clientOptions(options).build();
        var redis = new LettuceConnectionFactory(configuration, client);
        redis.setShareNativeConnection(false);
        redis.afterPropertiesSet();
        return redis;
    }

    private static byte[] syntheticPdf(String text) throws Exception {
        var output = new ByteArrayOutputStream();
        try (var pdf = new org.apache.pdfbox.pdmodel.PDDocument()) {
            var page = new org.apache.pdfbox.pdmodel.PDPage();
            pdf.addPage(page);
            try (var content = new org.apache.pdfbox.pdmodel.PDPageContentStream(pdf, page)) {
                content.beginText();
                content.setFont(new org.apache.pdfbox.pdmodel.font.PDType1Font(
                        org.apache.pdfbox.pdmodel.font.Standard14Fonts.FontName.HELVETICA), 12);
                content.newLineAtOffset(40, 700);
                content.showText(text);
                content.endText();
            }
            pdf.save(output);
        }
        return output.toByteArray();
    }

    private static final class CountingS3Store extends S3DocumentObjectStoreImpl {
        private final AtomicInteger calls;
        private final Runnable onSecondRead;

        private CountingS3Store(S3Client client, String bucket, AtomicInteger calls, Runnable onSecondRead) {
            super(client, bucket);
            this.calls = calls;
            this.onSecondRead = onSecondRead;
        }

        @Override
        public byte[] get(String key, long expectedBytes, long maxBytes) {
            if (calls.incrementAndGet() == 2) onSecondRead.run();
            return super.get(key, expectedBytes, maxBytes);
        }
    }
}
