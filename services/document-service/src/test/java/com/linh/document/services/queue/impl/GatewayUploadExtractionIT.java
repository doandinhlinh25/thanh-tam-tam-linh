package com.linh.document.services.queue.impl;

import static org.junit.jupiter.api.Assertions.*;
import static org.awaitility.Awaitility.await;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.linh.document.configuration.MongoPersistenceConfiguration;
import com.linh.document.constants.DocumentContract;
import com.linh.document.repository.*;
import com.linh.document.services.extraction.impl.*;
import com.linh.document.services.storage.impl.S3DocumentObjectStoreImpl;
import com.linh.document.utils.IngestionJobIds;
import io.lettuce.core.RedisURI;
import java.io.ByteArrayOutputStream;
import java.net.URI;
import java.net.http.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.KeyStore;
import java.security.cert.CertificateFactory;
import java.time.Duration;
import java.util.*;
import javax.net.ssl.*;
import org.apache.pdfbox.pdmodel.*;
import org.apache.pdfbox.pdmodel.font.PDType1Font;
import org.apache.pdfbox.pdmodel.font.Standard14Fonts;
import org.bson.Document;
import org.junit.jupiter.api.Test;
import org.springframework.data.mongodb.MongoTransactionManager;
import org.springframework.data.mongodb.core.*;
import org.springframework.data.redis.connection.RedisStandaloneConfiguration;
import org.springframework.data.redis.connection.lettuce.*;
import org.springframework.data.redis.connection.stream.*;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.stream.StreamMessageListenerContainer;
import software.amazon.awssdk.auth.credentials.*;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.S3Configuration;

/** Exercises the real Gateway, Auth, Tenant and Document services with an isolated worker. */
class GatewayUploadExtractionIT {
    private final ObjectMapper json = new ObjectMapper();
    private static final String ORIGIN = "https://kong:8443";
    private static final String STREAM = DocumentContract.INGEST_STREAM;
    private static final String COURSE = "00000000000000000000c100";
    private static final String OTHER = "00000000000000000000c500";
    private static final String TENANT = "00000000000000000000a100";
    private static final String KEY = "d03-gateway-upload";

    private static String env(String name) {
        return Objects.requireNonNull(System.getenv(name), "Missing isolated fixture configuration");
    }

    private HttpClient client() throws Exception {
        var store = KeyStore.getInstance(KeyStore.getDefaultType());
        store.load(null);
        try (var input = Files.newInputStream(Path.of(env("D03_CA")))) {
            store.setCertificateEntry("gateway", CertificateFactory.getInstance("X.509").generateCertificate(input));
        }
        var trust = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());
        trust.init(store);
        var ssl = SSLContext.getInstance("TLS");
        ssl.init(null, trust.getTrustManagers(), null);
        return HttpClient.newBuilder().sslContext(ssl).connectTimeout(Duration.ofSeconds(10)).build();
    }

    private record Session(String cookie, String csrf) {}

    private Session login(HttpClient client, String actor) throws Exception {
        var body = json.writeValueAsString(Map.of("email", "tenant-gateway-" + actor + "@example.com",
                "password", env("D03_AUTH_PASSWORD")));
        var request = HttpRequest.newBuilder(URI.create(ORIGIN + "/api/v1/auth/login"))
                .header("Origin", ORIGIN).header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(body)).build();
        var response = client.send(request, HttpResponse.BodyHandlers.ofString());
        assertEquals(200, response.statusCode(), "Real Auth login");
        String cookie = response.headers().firstValue("Set-Cookie").orElseThrow().split(";", 2)[0];
        return new Session(cookie, json.readTree(response.body()).path("csrfToken").asText());
    }

    private HttpResponse<String> upload(HttpClient client, String course, Session session, byte[] pdf,
            String origin, String csrf, boolean spoof) throws Exception {
        String boundary = "d03-gateway-boundary";
        var body = new ByteArrayOutputStream();
        body.writeBytes(("--" + boundary + "\r\nContent-Disposition: form-data; name=\"file\"; filename=\"fixture.pdf\""
                + "\r\nContent-Type: application/pdf\r\n\r\n").getBytes(StandardCharsets.UTF_8));
        body.writeBytes(pdf);
        body.writeBytes(("\r\n--" + boundary + "--\r\n").getBytes(StandardCharsets.UTF_8));
        var request = HttpRequest.newBuilder(URI.create(ORIGIN + "/api/v1/courses/" + course + "/documents"))
                .timeout(Duration.ofSeconds(30)).header("Origin", origin)
                .header("Content-Type", "multipart/form-data; boundary=" + boundary)
                .header("Idempotency-Key", KEY);
        if (session != null) request.header("Cookie", session.cookie());
        if (csrf != null) request.header("X-CSRF-Token", csrf);
        if (spoof) request.header("X-User-Id", "000000000000000000001100")
                .header("X-Tenant-Id", TENANT).header("X-Role", "tenant_owner")
                .header("X-Permissions", "document:upload").header("X-Authorization-Facts", "allow");
        return client.send(request.POST(HttpRequest.BodyPublishers.ofByteArray(body.toByteArray())).build(),
                HttpResponse.BodyHandlers.ofString());
    }

    private static byte[] pdf() throws Exception {
        var output = new ByteArrayOutputStream();
        try (var document = new PDDocument()) {
            document.addPage(new PDPage());
            try (var content = new PDPageContentStream(document, document.getPage(0))) {
                content.beginText();
                content.setFont(new PDType1Font(Standard14Fonts.FontName.HELVETICA), 12);
                content.newLineAtOffset(40, 700);
                content.showText("Gateway durable extraction");
                content.endText();
            }
            document.save(output);
        }
        return output.toByteArray();
    }

    private static LettuceConnectionFactory redis(String url) {
        var uri = RedisURI.create(url);
        var server = new RedisStandaloneConfiguration(uri.getHost(), uri.getPort());
        server.setUsername(uri.getUsername());
        server.setPassword(new String(uri.getPassword()));
        var factory = new LettuceConnectionFactory(server, LettuceClientConfiguration.builder().build());
        factory.setShareNativeConnection(false);
        factory.afterPropertiesSet();
        return factory;
    }

    @Test
    void realGatewayUploadPublishesExtractsAuditsAndAcknowledges() throws Exception {
        assertEquals("true", env("D03_GATEWAY_E2E"), "Run only in the isolated Gateway fixture");
        var factory = new SimpleMongoClientDatabaseFactory(env("DOCUMENT_MONGODB_URI"));
        var mongo = new MongoTemplate(factory);
        var transactions = new MongoPersistenceConfiguration()
                .documentTransactions(new MongoTransactionManager(factory));
        var workerFactory = redis(env("D03_WORKER_REDIS"));
        var operatorFactory = redis(env("D03_OPERATOR_REDIS"));
        var workerRedis = new StringRedisTemplate(workerFactory);
        var operator = new StringRedisTemplate(operatorFactory);
        var s3 = S3Client.builder().endpointOverride(URI.create(env("D03_S3_ENDPOINT"))).region(Region.US_EAST_1)
                .credentialsProvider(StaticCredentialsProvider.create(AwsBasicCredentials.create(
                        env("D03_S3_ACCESS"), env("D03_S3_SECRET"))))
                .serviceConfiguration(S3Configuration.builder().pathStyleAccessEnabled(true).build()).build();
        String bucket = "document-gateway-private";
        try (var client = client(); s3) {
            var owner = login(client, "owner");
            var student = login(client, "student");
            var outsider = login(client, "outsider");
            byte[] pdf = pdf();
            var collections = List.of(DocumentsRepository.DOCUMENTS, DocumentsRepository.JOBS,
                    DocumentsRepository.INGESTION_INTENTS, ExtractionAttemptsRepository.COLLECTION,
                    ExtractedPagesRepository.COLLECTION, "extraction_message_audit");
            var before = collections.stream().map(name -> mongo.getCollection(name).countDocuments()).toList();
            long objects = s3.listObjectsV2(r -> r.bucket(bucket)).keyCount();
            long events = Optional.ofNullable(operator.opsForStream().size(STREAM)).orElse(0L);
            assertEquals(401, upload(client, COURSE, null, pdf, ORIGIN, null, false).statusCode());
            assertEquals(401, upload(client, COURSE, new Session("tokenAdmin=invalid", "invalid"), pdf, ORIGIN, "invalid", false).statusCode());
            assertEquals(403, upload(client, COURSE, student, pdf, ORIGIN, student.csrf(), true).statusCode());
            assertEquals(403, upload(client, COURSE, outsider, pdf, ORIGIN, outsider.csrf(), true).statusCode());
            assertEquals(403, upload(client, OTHER, owner, pdf, ORIGIN, owner.csrf(), true).statusCode());
            assertEquals(403, upload(client, COURSE, owner, pdf, ORIGIN, null, false).statusCode());
            assertEquals(403, upload(client, COURSE, owner, pdf, ORIGIN, "invalid", false).statusCode());
            assertEquals(403, upload(client, COURSE, owner, pdf, "https://evil.example", owner.csrf(), false).statusCode());
            assertEquals(before, collections.stream().map(name -> mongo.getCollection(name).countDocuments()).toList());
            assertEquals(objects, s3.listObjectsV2(r -> r.bucket(bucket)).keyCount().longValue());
            assertEquals(events, Optional.ofNullable(operator.opsForStream().size(STREAM)).orElse(0L));

            var accepted = upload(client, COURSE, owner, pdf, ORIGIN, owner.csrf(), false);
            assertEquals(202, accepted.statusCode(), "Authorized multipart upload");
            var data = json.readTree(accepted.body()).path("data");
            String document = data.path("documentId").asText();
            assertFalse(document.isBlank());
            assertEquals(TENANT, data.path("tenantId").asText());
            String job = IngestionJobIds.forIdentity(document, DocumentContract.INITIAL_DOCUMENT_VERSION);
            var attempts = new ExtractionAttemptsRepository(mongo);
            var ledger = attempts.findVerified(TENANT, document, 1, job).orElseThrow();
            assertEquals("D03_REGISTERED", ledger.getString("registration"));
            assertEquals("CONFIRMED", mongo.getCollection(DocumentsRepository.INGESTION_INTENTS)
                    .find(new Document("_id", job)).first().getString("state"));
            assertEquals(events + 1, operator.opsForStream().size(STREAM));
            var pages = new ExtractedPagesRepository(mongo);
            var audits = new ExtractionMessageAuditRepository(mongo);
            var reservations = new ExtractionReservationService(mongo, transactions);
            var documents = new DocumentsRepository(mongo, transactions);
            var processor = new DocumentExtractionProcessor(documents, reservations,
                    new S3DocumentObjectStoreImpl(s3, bucket), new PdfBoxTextExtractor(),
                    new ExtractionCommitService(mongo, transactions, pages), 1048576, audits);
            String group = "d03-gateway-worker";
            workerRedis.opsForStream().createGroup(STREAM, ReadOffset.from("0-0"), group);
            var listener = new RedisExtractionStreamListener(new RedisExtractionWorker(attempts, reservations, json, audits),
                    processor, group, "worker", new SafeExtractionAcknowledger(workerRedis, audits, json));
            var container = StreamMessageListenerContainer.create(workerFactory);
            container.receive(Consumer.from(group, "worker"), StreamOffset.create(STREAM, ReadOffset.lastConsumed()), listener);
            container.start();
            try {
                await().atMost(Duration.ofSeconds(30)).until(() -> mongo.getCollection("extraction_message_audit")
                        .countDocuments(new Document("tenantId", TENANT).append("jobId", job)
                                .append("decision", "EXTRACTION_COMMITTED").append("verification", "VERIFIED")) > 0
                        && operator.opsForStream().pending(STREAM, group).getTotalPendingMessages() == 0);
            } finally {
                container.stop();
            }
            var extracted = mongo.getCollection(ExtractedPagesRepository.COLLECTION)
                    .find(new Document("tenantId", TENANT).append("documentId", document)).first();
            assertNotNull(extracted);
            assertEquals("Gateway durable extraction", extracted.getString("extractedText"));
            assertEquals(1, extracted.getInteger("documentVersion"));
            var stored = mongo.getCollection(DocumentsRepository.DOCUMENTS).find(new Document("_id", document)).first();
            assertEquals("PROCESSING", stored.getString("status"));
            var completed = mongo.getCollection(ExtractionAttemptsRepository.COLLECTION).find(new Document("_id", job)).first();
            assertEquals("EXTRACTED", completed.getString("state"));
            assertEquals(1, completed.getInteger("attemptCount"));
            assertNotNull(mongo.getCollection("extraction_message_audit").find(new Document("tenantId", TENANT)
                    .append("jobId", job).append("decision", "EXTRACTION_COMMITTED").append("verification", "VERIFIED")).first());
            assertEquals(0, operator.opsForStream().pending(STREAM, group).getTotalPendingMessages());
            var duplicate = upload(client, COURSE, owner, pdf, ORIGIN, owner.csrf(), false);
            assertEquals(202, duplicate.statusCode());
            assertEquals(document, json.readTree(duplicate.body()).path("data").path("documentId").asText());
            assertEquals(events + 1, operator.opsForStream().size(STREAM));
            assertEquals(1, mongo.getCollection(ExtractedPagesRepository.COLLECTION)
                    .countDocuments(new Document("tenantId", TENANT).append("documentId", document)));
            assertEquals(objects + 1, s3.listObjectsV2(r -> r.bucket(bucket)).keyCount().longValue());
            var logout = HttpRequest.newBuilder(URI.create(ORIGIN + "/api/v1/auth/logout"))
                    .header("Origin", ORIGIN).header("Cookie", owner.cookie())
                    .header("X-CSRF-Token", owner.csrf()).POST(HttpRequest.BodyPublishers.ofString("{}"))
                    .header("Content-Type", "application/json").build();
            assertEquals(200, client.send(logout, HttpResponse.BodyHandlers.discarding()).statusCode());
            assertEquals(401, upload(client, COURSE, owner, pdf, ORIGIN, owner.csrf(), false).statusCode());
            assertEquals(events + 1, operator.opsForStream().size(STREAM));
        } finally {
            workerFactory.destroy();
            operatorFactory.destroy();
            factory.destroy();
        }
    }
}
