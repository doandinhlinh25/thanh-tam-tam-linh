package com.linh.document.services.queue.impl;

import static org.awaitility.Awaitility.await;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.linh.document.configuration.ChunkingServiceConfiguration;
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
import com.linh.document.services.authorization.UploadCourseAuthorizationConfiguration;
import com.linh.document.services.authorization.impl.HttpCourseAuthorizationGatewayImpl;
import com.linh.document.services.business.impl.UploadServiceImpl;
import com.linh.document.services.chunking.ChunkSource;
import com.linh.document.services.extraction.impl.CommittedChunkReader;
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
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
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
import org.springframework.boot.autoconfigure.EnableAutoConfiguration;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.boot.WebApplicationType;
import org.springframework.boot.web.servlet.context.ServletWebServerApplicationContext;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;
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
        ConfigurableApplicationContext httpContext = null;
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
            httpContext = new SpringApplicationBuilder(SandboxHttpConfiguration.class)
                    .web(WebApplicationType.SERVLET)
                    .properties("server.address=127.0.0.1", "server.port=0", "spring.main.banner-mode=off",
                            "spring.autoconfigure.exclude=org.springframework.boot.autoconfigure.mongo.MongoAutoConfiguration,"
                            + "org.springframework.boot.autoconfigure.data.mongo.MongoDataAutoConfiguration,"
                            + "org.springframework.boot.autoconfigure.data.mongo.MongoRepositoriesAutoConfiguration,"
                            + "org.springframework.boot.autoconfigure.data.redis.RedisAutoConfiguration,"
                            + "org.springframework.boot.autoconfigure.data.redis.RedisRepositoriesAutoConfiguration")
                    .initializers(context -> {
                        context.getBeanFactory().registerSingleton("sandboxUploadService", uploadService);
                        context.getBeanFactory().registerSingleton("sandboxAuthorizationGateway", authorizationGateway);
                    }).run("--server.port=0", "--server.address=127.0.0.1",
                            "--spring.servlet.multipart.max-file-size=10MB");
            String uploadPath = DocumentContract.UPLOAD_PREFIX + COURSE_ID + DocumentContract.UPLOAD_SUFFIX;
            URI uploadUri = URI.create("http://127.0.0.1:"
                    + ((ServletWebServerApplicationContext) httpContext).getWebServer().getPort() + uploadPath);
            var anonymous = uploadHttp(uploadUri, null, idempotencyKey, pdf);
            assertEquals(401, anonymous.statusCode());
            assertEquals(0, authorizationCalls.get(), "missing session must be rejected before the authorization call");
            assertEquals(streamSizeBeforeTest + 1L, redis.opsForStream().size(DocumentContract.INGEST_STREAM));
            var denied = uploadHttp(uploadUri, "tokenAdmin=other-tenant", idempotencyKey, pdf);
            assertEquals(403, denied.statusCode());
            assertEquals(1, authorizationCalls.get());
            assertEquals(streamSizeBeforeTest + 1L, redis.opsForStream().size(DocumentContract.INGEST_STREAM));
            assertEquals(0L, mongo.getCollection(DocumentsRepository.DOCUMENTS).countDocuments());
            assertEquals(0, s3.listObjectsV2(request -> request.bucket(bucket)).keyCount().intValue());
            var accepted = uploadHttp(uploadUri, AUTH_SESSION_COOKIE, idempotencyKey, pdf);
            assertEquals(202, accepted.statusCode());
            var responseBody = mapper.readTree(accepted.body());
            assertEquals(true, responseBody.path("successful").asBoolean());
            var uploadedData = responseBody.path("data");
            String document = uploadedData.path("documentId").asText();
            assertNotNull(document);
            assertEquals(tenant, uploadedData.path("tenantId").asText());
            assertEquals(DocumentContract.QUEUED, uploadedData.path("status").asText());
            assertEquals(2, authorizationCalls.get());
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
            var chunker = new ChunkingServiceConfiguration().chunkingService(
                    "text-embedding-3-small", "unversioned-alias", "cl100k_base", 8191, 0, "", 512, 64);
            var chunkSource = new ChunkSource(tenant, COURSE_ID, document, DocumentContract.INITIAL_DOCUMENT_VERSION);
            String operation = ledger.getString("extractionOperationId");
            var chunks = new CommittedChunkReader(mongo, chunker).read(chunkSource, operation);
            assertEquals(1, chunks.size());
            assertEquals(expectedText, chunks.getFirst().text());
            assertEquals(chunkSource, chunks.getFirst().source());
            assertEquals(1, chunks.getFirst().pageFrom());

            long streamSizeAfterExtraction = redis.opsForStream().size(DocumentContract.INGEST_STREAM);
            var duplicateResponse = uploadHttp(uploadUri, AUTH_SESSION_COOKIE, idempotencyKey, pdf);
            assertEquals(202, duplicateResponse.statusCode());
            var duplicateBody = mapper.readTree(duplicateResponse.body());
            assertEquals(document, duplicateBody.path("data").path("documentId").asText());
            assertEquals(chunks, new CommittedChunkReader(mongo, chunker).read(chunkSource, operation));
            assertEquals(PROCESSING_STATUS, mongo.getCollection(DocumentsRepository.DOCUMENTS)
                    .find(new Document("_id", document)).first().getString("status"));
            assertEquals(tenant, duplicateBody.path("data").path("tenantId").asText());
            assertEquals(streamSizeAfterExtraction, redis.opsForStream().size(DocumentContract.INGEST_STREAM),
                    "idempotent upload reuse must not create a second publication");
            assertEquals(1, mongo.getCollection(ExtractedPagesRepository.COLLECTION)
                    .countDocuments(new Document("tenantId", tenant).append("documentId", document)));
        } finally {
            if (listenerContainer != null) listenerContainer.stop();
            if (httpContext != null) httpContext.close();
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

    /** Starts the real MVC endpoint with the same authorization interceptor used by the application. */
    @Configuration(proxyBeanMethods = false)
    @EnableAutoConfiguration
    @Import({UploadController.class, DocumentErrorHandler.class, UploadCourseAuthorizationInterceptor.class,
            UploadCourseAuthorizationConfiguration.class})
    static class SandboxHttpConfiguration {}

    private static HttpResponse<String> uploadHttp(URI uri, String cookie, String key, byte[] pdf) throws Exception {
        String boundary = "d03-" + UUID.randomUUID();
        var body = new ByteArrayOutputStream();
        body.writeBytes(("--" + boundary + "\r\nContent-Disposition: form-data; name=\""
                + DocumentContract.FILE_FIELD + "\"; filename=\"fixture.pdf\"\r\nContent-Type: "
                + DocumentContract.PDF_MIME + "\r\n\r\n").getBytes(StandardCharsets.UTF_8));
        body.writeBytes(pdf);
        body.writeBytes(("\r\n--" + boundary + "--\r\n").getBytes(StandardCharsets.UTF_8));
        var request = HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(20))
                .header("Content-Type", "multipart/form-data; boundary=" + boundary)
                .header(DocumentContract.IDEMPOTENCY_HEADER, key).header("X-Tenant-Id", "forged-tenant")
                .POST(HttpRequest.BodyPublishers.ofByteArray(body.toByteArray()));
        if (cookie != null) request.header("Cookie", cookie);
        try (var client = HttpClient.newHttpClient()) {
            return client.send(request.build(), HttpResponse.BodyHandlers.ofString());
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
