package com.linh.document.services.queue.impl;

import static org.awaitility.Awaitility.await;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.linh.document.configuration.MongoPersistenceConfiguration;
import com.linh.document.constants.DocumentContract;
import com.linh.document.repository.DocumentsRepository;
import com.linh.document.repository.ExtractedPagesRepository;
import com.linh.document.repository.ExtractionAttemptsRepository;
import com.linh.document.repository.ExtractionMessageAuditRepository;
import com.linh.document.repository.IngestionPublicationClaims;
import com.linh.document.controller.UploadController;
import com.linh.document.exception.DocumentErrorHandler;
import com.linh.document.services.authorization.UploadCourseAuthorizationInterceptor;
import com.linh.document.services.authorization.impl.HttpCourseAuthorizationGatewayImpl;
import com.linh.document.services.business.impl.UploadServiceImpl;
import com.linh.document.services.extraction.impl.DocumentExtractionProcessor;
import com.linh.document.services.extraction.impl.ExtractionCommitService;
import com.linh.document.services.extraction.impl.ExtractionReservationService;
import com.linh.document.services.extraction.impl.PdfBoxTextExtractor;
import com.linh.document.services.queue.impl.RedisExtractionStreamListener;
import com.linh.document.services.queue.impl.RedisExtractionWorker;
import com.linh.document.services.queue.impl.RedisIngestionQueueImpl;
import com.linh.document.services.queue.impl.SafeExtractionAcknowledger;
import com.linh.document.services.storage.impl.S3DocumentObjectStoreImpl;
import com.linh.document.utils.IngestionJobIds;
import java.io.ByteArrayOutputStream;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.Executors;
import com.sun.net.httpserver.HttpServer;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.font.PDType1Font;
import org.apache.pdfbox.pdmodel.font.Standard14Fonts;
import org.bson.Document;
import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.Test;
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
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.stream.StreamMessageListenerContainer;
import org.springframework.data.redis.serializer.StringRedisSerializer;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.support.TransactionTemplate;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.core.retry.RetryPolicy;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.S3Configuration;
import software.amazon.awssdk.services.s3.model.CreateBucketRequest;

/** Verifies the sandbox upload, publication, extraction and guarded ACK path with real dependencies. */
class DurableUploadExtractionIntegrationTest {
    @org.junit.jupiter.api.BeforeAll
    static void startNativeMinio() throws Exception {
        NativeMinioFixture.start();
    }

    @org.junit.jupiter.api.AfterAll
    static void stopNativeMinio() throws Exception {
        NativeMinioFixture.stop();
    }

    private static final String PROCESSING_STATUS = "PROCESSING";
    private static final String EXTRACTION_AUDIT_COLLECTION = "extraction_message_audit";
    private static final String COMMITTED_DECISION = "EXTRACTION_COMMITTED";
    private static final String COURSE_ID = "course";
    private static final String AUTH_SERVICE_TOKEN = "sandbox-document-service-token";
    private static final String AUTH_SESSION_COOKIE = "tokenAdmin=sandbox-session";

    @Test
    void uploadedPdfIsPublishedExtractedPersistedAndSafelyAcknowledged() throws Exception {
        String baseMongoUri = System.getenv("DOCUMENT_PAGES_TEST_MONGODB_URI");
        String redisPort = System.getenv("P03_REDIS_PORT");
        String endpoint = NativeMinioFixture.endpoint();
        String accessKey = NativeMinioFixture.access();
        String secretKey = NativeMinioFixture.secret();
        Assumptions.assumeTrue(baseMongoUri != null && redisPort != null && endpoint != null
                && accessKey != null && secretKey != null, "Dedicated D03 MongoDB, Redis and MinIO fixtures required");
        URI mongoAddress = URI.create(baseMongoUri);
        URI s3Address = URI.create(endpoint);
        assertEquals("127.0.0.1", mongoAddress.getHost());
        assertEquals("/d03_pages_fixture", mongoAddress.getPath());
        assertEquals(NativeMinioFixture.port(), s3Address.getPort());

        String database = "d03_upload_e2e_" + UUID.randomUUID().toString().replace("-", "");
        String mongoUri = baseMongoUri.replace("/d03_pages_fixture", "/" + database);
        String suffix = UUID.randomUUID().toString();
        String tenant = "d03-upload-" + suffix;
        String group = "d03-upload-" + suffix;
        String owner = "d03-worker-" + suffix;
        String bucket = "d03-upload-" + suffix.replace("-", "");
        String idempotencyKey = "upload-" + suffix;
        String expectedText = "Durable upload extraction fixture";
        byte[] pdf = syntheticPdf(expectedText);

        var mongoFactory = new SimpleMongoClientDatabaseFactory(mongoUri);
        var mongo = new MongoTemplate(mongoFactory);
        var persistence = new MongoPersistenceConfiguration();
        MongoTransactionManager transactionManager = persistence.documentTransactionManager(mongoFactory);
        TransactionTemplate transactions = persistence.documentTransactions(transactionManager);
        var redisConfiguration = new RedisStandaloneConfiguration("127.0.0.1", Integer.parseInt(redisPort));
        var clientConfiguration = LettuceClientConfiguration.builder()
                .clientOptions(io.lettuce.core.ClientOptions.builder().autoReconnect(false).build()).build();
        var redisFactory = new LettuceConnectionFactory(redisConfiguration, clientConfiguration);
        redisFactory.setShareNativeConnection(false);
        redisFactory.afterPropertiesSet();
        var redis = new StringRedisTemplate(redisFactory);
        redis.afterPropertiesSet();
        var s3 = S3Client.builder().endpointOverride(s3Address).region(Region.US_EAST_1)
                .credentialsProvider(StaticCredentialsProvider.create(AwsBasicCredentials.create(accessKey, secretKey)))
                .serviceConfiguration(S3Configuration.builder().pathStyleAccessEnabled(true).build())
                .overrideConfiguration(config -> config.retryPolicy(RetryPolicy.none())
                        .apiCallTimeout(Duration.ofSeconds(10)).apiCallAttemptTimeout(Duration.ofSeconds(8)))
                .build();
        var listenerExecutor = Executors.newSingleThreadExecutor();
        StreamMessageListenerContainer<String, MapRecord<String, String, String>> listenerContainer = null;
        HttpServer authorizationServer = null;
        var bucketCreated = false;
        try {
            await().atMost(Duration.ofSeconds(20)).pollInterval(Duration.ofMillis(200)).until(() -> {
                try {
                    s3.listBuckets();
                    return true;
                } catch (RuntimeException unavailable) {
                    return false;
                }
            });
            s3.createBucket(CreateBucketRequest.builder().bucket(bucket).build());
            bucketCreated = true;
            long streamSizeBeforeTest = redis.opsForStream().size(DocumentContract.INGEST_STREAM);
            var bootstrapId = redis.opsForStream().add(MapRecord.create(DocumentContract.INGEST_STREAM,
                    Map.of("payload", "sandbox-bootstrap")));
            assertNotNull(bootstrapId);
            redis.opsForStream().createGroup(DocumentContract.INGEST_STREAM, ReadOffset.latest(), group);

            var pages = new ExtractedPagesRepository(mongo);
            pages.initializeIndexes();
            var documents = new DocumentsRepository(mongo, transactions);
            documents.initializeIndexes();
            var attempts = new ExtractionAttemptsRepository(mongo);
            var audits = new ExtractionMessageAuditRepository(mongo);
            var reservations = new ExtractionReservationService(mongo, transactions);
            var mapper = new ObjectMapper();
            var publisher = new IngestionIntentPublisher(attempts, new IngestionPublicationClaims(mongo),
                    new RedisIngestionQueueImpl(redis, mapper));
            UploadServiceImpl uploadService;
            try (var validation = jakarta.validation.Validation.buildDefaultValidatorFactory()) {
                uploadService = new UploadServiceImpl(documents, new S3DocumentObjectStoreImpl(s3, bucket),
                        publisher, validation.getValidator(), 60000);
            }
            var authorizationCalls = new AtomicInteger();
            authorizationServer = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
            authorizationServer.createContext("/internal/authorization/course", exchange -> {
                authorizationCalls.incrementAndGet();
                var body = mapper.readTree(exchange.getRequestBody());
                var valid = ("Bearer " + AUTH_SERVICE_TOKEN).equals(exchange.getRequestHeaders().getFirst("Authorization"))
                        && AUTH_SESSION_COOKIE.equals(exchange.getRequestHeaders().getFirst("Cookie"))
                        && COURSE_ID.equals(body.path("courseId").asText());
                var status = valid ? 200 : 403;
                var response = valid
                        ? Map.of("successful", true, "data", Map.of("allowed", true, "tenantId", tenant,
                                "userId", "sandbox-uploader"))
                        : Map.of("successful", false, "data", Map.of("allowed", false));
                byte[] responseBytes = mapper.writeValueAsBytes(response);
                exchange.getResponseHeaders().set("Content-Type", "application/json");
                exchange.sendResponseHeaders(status, responseBytes.length);
                try (var output = exchange.getResponseBody()) { output.write(responseBytes); }
            });
            authorizationServer.start();
            String authorizationUrl = "http://127.0.0.1:" + authorizationServer.getAddress().getPort()
                    + "/internal/authorization/course";
            var authorizationGateway = new HttpCourseAuthorizationGatewayImpl(authorizationUrl,
                    AUTH_SERVICE_TOKEN, 2000, mapper);
            MockMvc mvc = MockMvcBuilders.standaloneSetup(new UploadController(uploadService))
                    .setControllerAdvice(new DocumentErrorHandler())
                    .addInterceptors(new UploadCourseAuthorizationInterceptor(authorizationGateway)).build();
            String uploadPath = DocumentContract.UPLOAD_PREFIX + COURSE_ID + DocumentContract.UPLOAD_SUFFIX;
            MockMultipartFile uploadFile = new MockMultipartFile(DocumentContract.FILE_FIELD, "fixture.pdf",
                    DocumentContract.PDF_MIME, pdf);
            var anonymous = mvc.perform(multipart(uploadPath).file(uploadFile)
                    .header(DocumentContract.IDEMPOTENCY_HEADER, idempotencyKey)).andReturn();
            assertEquals(401, anonymous.getResponse().getStatus());
            assertEquals(0, authorizationCalls.get(), "missing session must be rejected before the authorization call");
            assertEquals(streamSizeBeforeTest + 1L, redis.opsForStream().size(DocumentContract.INGEST_STREAM));
            var accepted = mvc.perform(multipart(uploadPath).file(uploadFile)
                    .header(DocumentContract.IDEMPOTENCY_HEADER, idempotencyKey)
                    .header("Cookie", AUTH_SESSION_COOKIE)
                    .param("tenantId", "forged-tenant").param("userId", "forged-user")).andReturn();
            assertEquals(202, accepted.getResponse().getStatus());
            var responseBody = mapper.readTree(accepted.getResponse().getContentAsString());
            assertEquals(true, responseBody.path("successful").asBoolean());
            var uploadedData = responseBody.path("data");
            String document = uploadedData.path("documentId").asText();
            assertNotNull(document);
            assertEquals(tenant, uploadedData.path("tenantId").asText());
            assertEquals(DocumentContract.QUEUED, uploadedData.path("status").asText());
            assertEquals(1, authorizationCalls.get());
            String job = IngestionJobIds.forIdentity(document, DocumentContract.INITIAL_DOCUMENT_VERSION);
            assertNotNull(attempts.findVerified(tenant, document, DocumentContract.INITIAL_DOCUMENT_VERSION, job).orElse(null));
            Document intent = mongo.getCollection(DocumentsRepository.INGESTION_INTENTS)
                    .find(new Document("_id", job)).first();
            assertNotNull(intent);
            assertEquals("CONFIRMED", intent.getString("state"));
            assertEquals(streamSizeBeforeTest + 2L, redis.opsForStream().size(DocumentContract.INGEST_STREAM),
                    "one bootstrap and one durable upload event should exist in this dedicated test stream");

            var worker = new RedisExtractionWorker(attempts, reservations, mapper, audits);
            var processor = new DocumentExtractionProcessor(documents, reservations,
                    new S3DocumentObjectStoreImpl(s3, bucket), new PdfBoxTextExtractor(),
                    new ExtractionCommitService(mongo, transactions, pages), 1048576, audits);
            var acknowledger = new SafeExtractionAcknowledger(redis, audits, mapper);
            var listener = new RedisExtractionStreamListener(worker, processor, group, owner, acknowledger);
            var options = StreamMessageListenerContainer.StreamMessageListenerContainerOptions.builder()
                    .pollTimeout(Duration.ofMillis(100)).executor(listenerExecutor)
                    .serializer(new StringRedisSerializer()).build();
            listenerContainer = StreamMessageListenerContainer.create(redisFactory, options);
            listenerContainer.receive(Consumer.from(group, owner),
                    StreamOffset.create(DocumentContract.INGEST_STREAM, ReadOffset.lastConsumed()), listener);
            listenerContainer.start();

            await().atMost(Duration.ofSeconds(30)).pollInterval(Duration.ofMillis(100)).until(() -> {
                Document ledger = mongo.getCollection(ExtractionAttemptsRepository.COLLECTION)
                        .find(new Document("_id", job)).first();
                return ledger != null && "EXTRACTED".equals(ledger.getString("state"))
                        && redis.opsForStream().pending(DocumentContract.INGEST_STREAM, group).getTotalPendingMessages() == 0;
            });

            Document ledger = mongo.getCollection(ExtractionAttemptsRepository.COLLECTION).find(new Document("_id", job)).first();
            Document savedDocument = mongo.getCollection(DocumentsRepository.DOCUMENTS).find(new Document("_id", document)).first();
            Document savedJob = mongo.getCollection(DocumentsRepository.JOBS).find(new Document("_id", job)).first();
            Document page = mongo.getCollection(ExtractedPagesRepository.COLLECTION)
                    .find(new Document("tenantId", tenant).append("documentId", document)).first();
            assertEquals(1, ledger.getInteger("attemptCount"));
            assertEquals(1L, ledger.getLong("fencingToken"));
            assertEquals(PROCESSING_STATUS, savedDocument.getString("status"));
            assertEquals(PROCESSING_STATUS, savedJob.getString("status"));
            assertEquals(1, savedDocument.getInteger("pageCount"));
            assertNotNull(page);
            assertEquals(tenant, page.getString("tenantId"));
            assertEquals(document, page.getString("documentId"));
            assertEquals(DocumentContract.INITIAL_DOCUMENT_VERSION, page.getInteger("documentVersion"));
            assertEquals(expectedText, page.getString("extractedText"));
            Document source = ledger.get("reservationSource", Document.class);
            assertNotNull(source);
            assertEquals(DocumentContract.INGEST_STREAM, source.getString("stream"));
            assertEquals(group, source.getString("group"));
            assertNotNull(source.getString("messageId"));
            assertEquals(ledger.getString("extractionOperationId"), page.getString("extractionOperationId"));
            Document committedAudit = mongo.getCollection(EXTRACTION_AUDIT_COLLECTION)
                    .find(new Document("_id", source).append("tenantId", tenant).append("jobId", job)
                            .append("decision", COMMITTED_DECISION).append("verification", "VERIFIED")).first();
            assertNotNull(committedAudit);
            assertEquals(0, redis.opsForStream().pending(DocumentContract.INGEST_STREAM, group).getTotalPendingMessages());

            long streamSizeAfterExtraction = redis.opsForStream().size(DocumentContract.INGEST_STREAM);
            var duplicateResponse = mvc.perform(multipart(uploadPath).file(uploadFile)
                    .header(DocumentContract.IDEMPOTENCY_HEADER, idempotencyKey)
                    .header("Cookie", AUTH_SESSION_COOKIE)).andReturn();
            assertEquals(202, duplicateResponse.getResponse().getStatus());
            var duplicateBody = mapper.readTree(duplicateResponse.getResponse().getContentAsString());
            assertEquals(document, duplicateBody.path("data").path("documentId").asText());
            assertEquals(tenant, duplicateBody.path("data").path("tenantId").asText());
            assertEquals(streamSizeAfterExtraction, redis.opsForStream().size(DocumentContract.INGEST_STREAM),
                    "idempotent upload reuse must not create a second publication");
            assertEquals(1, mongo.getCollection(ExtractedPagesRepository.COLLECTION)
                    .countDocuments(new Document("tenantId", tenant).append("documentId", document)));
        } finally {
            if (listenerContainer != null) listenerContainer.stop();
            if (authorizationServer != null) authorizationServer.stop(0);
            listenerExecutor.shutdown();
            if (!listenerExecutor.awaitTermination(5, java.util.concurrent.TimeUnit.SECONDS)) {
                listenerExecutor.shutdownNow();
            }
            if (bucketCreated) {
                s3.listObjectsV2(request -> request.bucket(bucket)).contents()
                        .forEach(object -> s3.deleteObject(request -> request.bucket(bucket).key(object.key())));
                s3.deleteBucket(request -> request.bucket(bucket));
            }
            s3.close();
            redisFactory.destroy();
            mongoFactory.destroy();
        }
    }

    private static byte[] syntheticPdf(String text) throws Exception {
        var output = new ByteArrayOutputStream();
        try (var pdf = new PDDocument()) {
            pdf.addPage(new PDPage());
            try (var content = new PDPageContentStream(pdf, pdf.getPage(0))) {
                content.beginText();
                content.setFont(new PDType1Font(Standard14Fonts.FontName.HELVETICA), 12);
                content.newLineAtOffset(40, 700);
                content.showText(text);
                content.endText();
            }
            pdf.save(output);
        }
        return output.toByteArray();
    }
}
