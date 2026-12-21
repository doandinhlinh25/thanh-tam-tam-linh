package com.linh.document.services.queue.impl;

import static org.awaitility.Awaitility.await;
import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.linh.document.configuration.ChunkingServiceConfiguration;
import com.linh.document.configuration.EmbeddingConfiguration;
import com.linh.document.constants.DocumentContract;
import com.linh.document.controller.CourseDocumentDeletionController;
import com.linh.document.dto.response.ApiResponse;
import com.linh.document.entity.Documents;
import com.linh.document.exception.DocumentException;
import com.linh.document.repository.*;
import com.linh.document.services.authorization.AuthorizedActor;
import com.linh.document.services.authorization.ReportingAuthorizationGateway;
import com.linh.document.services.business.*;
import com.linh.document.services.storage.StoragePolicyGateway;
import com.linh.document.services.storage.StorageQuotaService;
import com.linh.document.services.extraction.impl.*;
import com.linh.document.services.storage.IDocumentObjectStore;
import com.linh.document.services.storage.impl.S3DocumentObjectStoreImpl;
import com.linh.document.utils.IngestionJobIds;
import com.sun.net.httpserver.HttpServer;
import java.io.ByteArrayOutputStream;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.UncheckedIOException;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.time.Duration;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import org.apache.pdfbox.pdmodel.*;
import org.apache.pdfbox.pdmodel.font.*;
import org.bson.Document;
import org.bson.types.ObjectId;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.core.io.support.ResourcePropertySource;
import org.springframework.data.mongodb.MongoTransactionManager;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.SimpleMongoClientDatabaseFactory;
import org.springframework.data.redis.connection.lettuce.LettuceConnectionFactory;
import org.springframework.data.redis.connection.stream.ReadOffset;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.transaction.support.TransactionTemplate;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;

class AutomaticExtractionWorkerTest {
    private static final String STREAM = DocumentContract.INGEST_STREAM;
    private static final String REVISION = "97b0c614be4d77ee51c0cef4e5f07c00f9eb65b3";
    private final String id = UUID.randomUUID().toString();
    private final String tenant = new ObjectId().toHexString(), course = new ObjectId().toHexString();
    private final String group = "ready-" + id;

    @Test void disabledByDefault() {
        new ApplicationContextRunner().withUserConfiguration(AutomaticExtractionWorker.class,
                PendingExtractionRecovery.class).run(context -> {
            assertNull(context.getStartupFailure());
            assertTrue(context.getBeansOfType(AutomaticExtractionWorker.class).isEmpty());
        });
    }

    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.ValueSource(booleans = {false, true})
    void automaticallyPublishesAfterEarlyDeliveryOrCrash(boolean crash) throws Exception {
        var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/v1/embeddings", exchange -> {
            try (exchange) {
                var body = new ObjectMapper().readTree(exchange.getRequestBody());
                assertEquals("demo@r1", body.path("model").asText());
                String input = body.path("input").toString();
                assertTrue(input.contains("Software testing lesson") || input.contains("index readiness"));
                byte[] output = """
                        {"model":"demo@r1","data":[{"index":0,"embedding":[3,4]}]}
                        """.getBytes(java.nio.charset.StandardCharsets.UTF_8);
                exchange.sendResponseHeaders(200, output.length);
                exchange.getResponseBody().write(output);
            }
        });
        server.start();
        try { exercise(server.getAddress().getPort(), false, crash, false); }
        finally { server.stop(0); }
    }

    @Test
    @EnabledIfEnvironmentVariable(named = "DOCUMENT_QWEN_IT", matches = "true")
    void automaticallyPublishesWithRealQwen() throws Exception {
        exercise(8090, true, false, false);
    }

    /** Purge, deletion permissions and the one-time quota refund. Reported as skipped unless both flags are set. */
    @Test
    @EnabledIfEnvironmentVariable(named = "DOCUMENT_QWEN_IT", matches = "true")
    @EnabledIfEnvironmentVariable(named = "DOCUMENT_CLEANUP_IT", matches = "true")
    void purgesAndDeletesWithRealQwen() throws Exception {
        exercise(8090, true, false, true);
    }

    private void exercise(int port, boolean real, boolean crash, boolean cleanup) throws Exception {
        String uri = System.getenv("DOCUMENT_PAGES_TEST_MONGODB_URI");
        String redisPort = System.getenv("P03_REDIS_PORT"), endpoint = NativeMinioFixture.endpoint();
        Assumptions.assumeTrue(uri != null && redisPort != null && endpoint != null);
        assertEquals("127.0.0.1", URI.create(uri).getHost());
        assertEquals("/d03_pages_fixture", URI.create(uri).getPath());
        assertEquals("127.0.0.1", URI.create(endpoint).getHost());
        // Spring initializes production unique indexes. Keep them away from partial D03 fixtures.
        String isolated = "/d03_auto_" + id.replace("-", "");
        var factory = new SimpleMongoClientDatabaseFactory(uri.replace("/d03_pages_fixture", isolated));
        var redisFactory = new LettuceConnectionFactory("127.0.0.1", Integer.parseInt(redisPort));
        redisFactory.afterPropertiesSet();
        var redis = new StringRedisTemplate(redisFactory);
        try (var s3 = S3Client.builder().endpointOverride(URI.create(endpoint)).region(Region.US_EAST_1)
                .forcePathStyle(true).credentialsProvider(StaticCredentialsProvider.create(
                        AwsBasicCredentials.create(NativeMinioFixture.access(), NativeMinioFixture.secret()))).build()) {
            String bucket = "ready-" + id;
            s3.createBucket(builder -> builder.bucket(bucket));
            var storage = new S3DocumentObjectStoreImpl(s3, bucket) {
                private boolean failOnce = crash;
                @Override public byte[] get(String path, long size, long max) {
                    if (failOnce) {
                        failOnce = false;
                        throw new IllegalStateException(new java.net.ConnectException("fixture"));
                    }
                    return super.get(path, size, max);
                }
            };
            var mongo = new MongoTemplate(factory);
            var tx = new TransactionTemplate(new MongoTransactionManager(factory));
            var docs = new DocumentsRepository(mongo, tx);
            var mapper = new ObjectMapper();
            var pdf = pdf();
            String key = tenant + "/" + course + "/" + id + "/1.pdf";
            storage.put(key, pdf);
            var saved = docs.createIfAbsent(new Documents(id, tenant, course, new ObjectId().toHexString(), id,
                    "fixture.pdf", pdf.length, HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(pdf)),
                    key, "COURSE", "UPLOADED", 1, null, null, null, null));
            String job = IngestionJobIds.forDocument(saved);
            var stream = redis.<String, String>opsForStream();
            stream.createGroup(STREAM, ReadOffset.latest(), group);
            var event = mapper.writeValueAsString(Map.of("event", DocumentContract.INGEST_EVENT, "eventVersion", 1,
                    "tenantId", tenant, "courseId", course, "documentId", id, "documentVersion", 1, "jobId", job));
            var config = new ResourcePropertySource("classpath:application.properties");
            if (crash) {
                docs.markQueued(saved);
                stream.add(STREAM, Map.of("payload", event));
                var pending = stream.read(org.springframework.data.redis.connection.stream.Consumer.from(group, "worker"),
                        org.springframework.data.redis.connection.stream.StreamOffset.create(STREAM, ReadOffset.lastConsumed()));
                assertEquals(1, pending.size());
                assertEquals(0, mongo.getCollection("extraction_message_audit").countDocuments());
            }
            new ApplicationContextRunner().withInitializer(ctx -> ctx.getEnvironment().getPropertySources().addLast(config))
                    .withUserConfiguration(AutomaticExtractionWorker.class, PendingExtractionRecovery.class,
                            RedisExtractionWorker.class, DocumentExtractionProcessor.class, PdfBoxTextExtractor.class,
                            ExtractionAttemptsRepository.class, ExtractionMessageAuditRepository.class,
                            ExtractedPagesRepository.class, ExtractionCommitService.class, ExtractionReservationService.class,
                            ChunkingServiceConfiguration.class, CommittedChunkReader.class, EmbeddingConfiguration.class,
                            IndexPublication.class)
                    .withBean(MongoTemplate.class, () -> mongo).withBean(TransactionTemplate.class, () -> tx)
                    .withBean(DocumentsRepository.class, () -> docs).withBean(StringRedisTemplate.class, () -> redis)
                    .withBean(ObjectMapper.class, () -> mapper).withBean(IDocumentObjectStore.class, () -> storage)
                    .withPropertyValues("MAX_UPLOAD_BYTES=1048576", "document.extraction.worker.enabled=true",
                            "document.extraction.worker.poll-ms=200", "document.extraction.pending-recovery.enabled=true",
                            "document.extraction.pending-recovery.group=" + group, "document.extraction.pending-recovery.consumer=worker",
                            "document.extraction.pending-recovery.delay-ms=1000", "document.extraction.pending-recovery.min-idle-ms=1000",
                            "document.chunking.enabled=true", "document.embedding.enabled=true", "document.embedding.poll-ms=250",
                            "document.embedding.local-port=" + port, "document.embedding.timeout-ms=60000",
                            "document.embedding.model=" + (real ? "Qwen/Qwen3-Embedding-0.6B" : "demo"),
                            "document.embedding.revision=" + (real ? REVISION : "r1"),
                            "document.embedding.index-version=" + (real ? "qwen3e-0.6b-1024-v1" : "test"),
                            "document.embedding.dimension=" + (real ? 1024 : 2),
                            "document.embedding.request-dimensions=false", "document.embedding.batch-size=1")
                    .run(context -> {
                        assertNull(context.getStartupFailure());
                        // Cover both normal delivery and XADD racing markQueued on the same PEL entry.
                        if (real) docs.markQueued(saved);
                        if (!crash) assertNotNull(stream.add(STREAM, Map.of("payload", event)));
                        if (!real && !crash) {
                            var audit = new Document("documentId", id).append("classification", "DOCUMENT_PRESENT");
                            await().atMost(Duration.ofSeconds(12)).until(() ->
                                    mongo.getCollection("extraction_message_audit").countDocuments(audit) == 1);
                            assertEquals(1, stream.pending(STREAM, group).getTotalPendingMessages());
                            docs.markQueued(saved);
                        }
                        var ready = new Document("_id", id).append("status", "COMPLETED").append("indexStatus", "READY");
                        await().atMost(Duration.ofSeconds(real ? 120 : 40)).until(() ->
                                mongo.getCollection("documents").countDocuments(ready) == 1);
                        await().atMost(Duration.ofSeconds(5)).until(() -> stream.pending(STREAM, group).getTotalPendingMessages() == 0);
                        var rows = mongo.getCollection("document_chunk_vectors");
                        var scope = new Document("tenantId", tenant).append("documentId", id).append("courseId", course);
                        assertEquals(1, rows.countDocuments(scope));
                        var vector = rows.find(scope).first().get("payload", Document.class).getList("vector", Double.class);
                        assertEquals(real ? 1024 : 2, vector.size());
                        if (!real) assertEquals(List.of(0.6, 0.8), vector);
                        var search = new CourseVectorSearch(mongo, context.getBean(VersionedEmbeddingWorker.class),
                                (tenantId, courseId, proof) -> { throw new AssertionError("Unexpected user request"); });
                        var status = search.indexStatus();
                        assertTrue(status.ready());
                        assertEquals(real ? "qwen3e-0.6b-1024-v1" : "test", status.indexVersion());
                        assertEquals(crash ? 2 : 1, mongo.getCollection("extraction_message_attempts")
                                .find(new Document("_id", job)).first().getInteger("attemptCount"));
                        if (cleanup)
                            verifyCleanup(mongo, tx, storage, docs, redis, context.getBean(VersionedEmbeddingWorker.class), pdf);
                    });
        } finally {
            redisFactory.destroy();
            factory.destroy();
        }
    }

    private void verifyCleanup(MongoTemplate mongo, TransactionTemplate tx, IDocumentObjectStore storage,
            DocumentsRepository docs, StringRedisTemplate redis, VersionedEmbeddingWorker worker, byte[] pdf) throws Exception {
        String actor = new ObjectId().toHexString(), control = UUID.randomUUID().toString();
        var operations = new DocumentOperationsService(mongo, tx, storage, true, true, true);
        var versions = new DocumentVersionService(mongo, operations, storage, true, true, true, 1048576);
        var purge = new DocumentVersionCleanup(mongo, operations, storage, true, true);
        var deletion = new CourseDocumentDeletion(mongo, operations);
        var policy = org.mockito.Mockito.mock(StoragePolicyGateway.class);
        org.mockito.Mockito.when(policy.limit(tenant)).thenReturn(1_048_576L);
        var quota = new StorageQuotaService(mongo, tx, policy, true);
        var cleanup = new CourseDeletionCleanup(mongo, operations, storage, quota, false);
        var search = new CourseVectorSearch(mongo, worker, (t, c, proof) ->
                new AuthorizedActor(actor, t, c, java.time.Instant.now().plusSeconds(90), java.time.Instant.now()));
        var request = new CourseVectorSearch.Request("cleanup", "course_only", tenant, course, actor,
                "chat:ask", "Software testing lesson", 10, "qwen3e-0.6b-1024-v1");
        var vectors = mongo.getCollection("document_chunk_vectors");
        var scope = new Document("tenantId", tenant).append("courseId", course).append("documentId", id);
        var old = new Document(scope).append("documentVersion", 1);
        String oldKey = tenant + "/" + course + "/" + id + "/1.pdf";
        String controlKey = tenant + "/" + course + "/" + control + "/1.pdf";
        storage.put(controlKey, pdf);
        var other = docs.createIfAbsent(new Documents(control, tenant, course, actor, control, "control.pdf",
                pdf.length, HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(pdf)),
                controlKey, "COURSE", "UPLOADED", 1, null, null, null, null));
        queueAndWait(docs, redis, mongo, other);
        // Both course documents are charged to the tenant's storage ledger, as a committed upload is.
        mongo.insert(new Document("_id", "tenant:" + tenant).append("tenantId", tenant).append("initialized", true)
                .append("usedBytes", 0L).append("reservedBytes", 0L).append("allocatedBytes", 0L)
                .append("fileCount", 0L), StorageQuotaService.ACCOUNTS);
        for (String charged : List.of(id, control)) {
            quota.reserve(tenant, "course", charged, pdf.length);
            quota.commit(tenant, "course", charged);
        }
        assertLedger(quota.summary(tenant), 2L * pdf.length, 2);
        versions.replace(tenant, course, id, actor, UUID.randomUUID().toString(), 1, "two.pdf", pdf(), () -> {});
        var current = docs.findByDocumentIdAndTenantId(id, tenant).orElseThrow();
        assertEquals(2, current.documentVersion());
        queueAndWait(docs, redis, mongo, current);
        assertEquals(2, vectors.countDocuments(scope));
        assertEquals("PURGING", versions.purge(tenant, course, id, 1, 2, actor).get("state"));
        await().atMost(Duration.ofSeconds(30)).until(() -> {
            purge.sweep();
            purge.sweepVectors();
            return vectors.countDocuments(old) == 0;
        });
        assertFalse(storage.exists(oldKey));
        assertTrue(storage.exists(current.storageKey()));
        assertEquals(1, vectors.countDocuments(scope));
        assertEquals(1, mongo.getCollection("document_versions").countDocuments(new Document(old).append("state", "PURGED")));
        var hits = search.search(request, "fixture").candidates();
        assertEquals(2, hits.size());
        assertTrue(hits.stream().anyMatch(hit -> hit.documentId().equals(id) && hit.documentVersion() == 2
                && hit.pageFrom() == 1 && hit.pageTo() == 1));
        try (var tenantService = new TenantFixture(tenant, course)) {
            var controller = new CourseDocumentDeletionController(deletion,
                    new ReportingAuthorizationGateway(tenantService.url, TenantFixture.TOKEN));
            // Tenant hides the course from a student and from another tenant's owner (404), and refuses
            // an actor without membership in the selected tenant (403). Nothing is accepted.
            assertEquals(HttpStatus.NOT_FOUND, denied(() -> controller.delete(course, id, browser(tenant, "student"))));
            assertEquals(HttpStatus.NOT_FOUND, denied(() -> controller.progress(course, id, browser(tenant, "student"))));
            assertEquals(HttpStatus.FORBIDDEN, denied(() -> controller.delete(course, id, browser(tenant, "outsider"))));
            assertEquals(HttpStatus.NOT_FOUND,
                    denied(() -> controller.delete(course, id, browser(tenantService.otherTenant, "outsider"))));
            assertEquals(0, mongo.getCollection("course_document_deletions").countDocuments(new Document("documentId", id)));
            assertEquals("COMPLETED", docs.findByDocumentIdAndTenantId(id, tenant).orElseThrow().status());
            assertEquals(2, search.search(request, "fixture").candidates().size());

            var response = controller.delete(course, id, browser(tenant, "lecturer"));
            assertEquals(HttpStatus.ACCEPTED, response.getStatusCode());
            var accepted = data(response);
            assertEquals("DELETING", accepted.get("status"));
            assertEquals(1, vectors.countDocuments(scope));
            assertEquals(List.of(control), search.search(request, "fixture").candidates().stream()
                    .map(CourseVectorSearch.Candidate::documentId).toList());
            await().atMost(Duration.ofSeconds(30)).until(() -> {
                cleanup.sweep();
                return "DONE".equals(deletion.progress(tenant, course, id).get("cleanupStatus"));
            });
            // The refund happens once, when cleanup finishes; the control document stays charged.
            var refunded = quota.summary(tenant);
            assertLedger(refunded, pdf.length, 1);
            var ledger = mongo.getCollection(StorageQuotaService.ENTRIES);
            assertEquals("released", ledger.find(new Document("_id", "course:" + id)).first().getString("state"));
            assertEquals("committed", ledger.find(new Document("_id", "course:" + control)).first().getString("state"));

            var repeated = controller.delete(course, id, browser(tenant, "owner"));
            assertEquals(HttpStatus.OK, repeated.getStatusCode());
            assertEquals(accepted.get("deletionId"), data(repeated).get("deletionId"));
            assertEquals("DELETED", data(repeated).get("status"));
            cleanup.sweep();
            cleanup.reconcile();
            var after = quota.summary(tenant);
            for (String field : List.of("usedBytes", "reservedBytes", "allocatedBytes", "fileCount"))
                assertEquals(refunded.get(field), after.get(field), field);
        }
        assertEquals(0, vectors.countDocuments(scope));
        assertEquals(0, mongo.getCollection("extracted_pages").countDocuments(new Document("documentId", id)));
        assertFalse(storage.exists(current.storageKey()));
        assertTrue(storage.exists(controlKey));
        assertEquals(List.of(control), search.search(request, "fixture").candidates().stream()
                .map(CourseVectorSearch.Candidate::documentId).toList());
    }

    private static void assertLedger(Map<String, Object> summary, long usedBytes, long files) {
        assertEquals(usedBytes, ((Number) summary.get("usedBytes")).longValue());
        assertEquals(0L, ((Number) summary.get("reservedBytes")).longValue());
        assertEquals(usedBytes, ((Number) summary.get("allocatedBytes")).longValue());
        assertEquals(files, ((Number) summary.get("fileCount")).longValue());
    }

    private MockHttpServletRequest browser(String tenantId, String account) {
        var request = new MockHttpServletRequest("DELETE", "/api/v1/courses/" + course + "/documents/" + id);
        request.addHeader("x-tenant-id", tenantId);
        request.addHeader("cookie", "tokenAdmin=" + account);
        request.addHeader("origin", TenantFixture.ORIGIN);
        request.addHeader("x-csrf-token", TenantFixture.CSRF);
        return request;
    }

    private static HttpStatus denied(org.junit.jupiter.api.function.Executable call) {
        return assertThrows(DocumentException.class, call).status();
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> data(org.springframework.http.ResponseEntity<?> response) {
        return (Map<String, Object>) ((ApiResponse<?>) response.getBody()).data();
    }

    /**
     * Tenant's real authorize route and course policy on loopback (src/test/node), with a disposable
     * database on the sandbox MongoDB. Only the Auth identity behind each tokenAdmin cookie is synthetic.
     */
    private static final class TenantFixture implements AutoCloseable {
        static final String TOKEN = "document-to-tenant-delete-fixture-token-0001";
        static final String ORIGIN = "http://localhost:3000", CSRF = "delete-fixture-csrf";
        final String url, otherTenant = new ObjectId().toHexString();
        private final Process process;

        TenantFixture(String tenant, String course) throws Exception {
            var root = Path.of("..", "..").toAbsolutePath().normalize();
            var script = root.resolve("services/document-service/src/test/node/tenant-delete-authorization.mts");
            var accounts = Map.of("owner", new ObjectId().toHexString(), "lecturer", new ObjectId().toHexString(),
                    "student", new ObjectId().toHexString(), "outsider", new ObjectId().toHexString());
            var config = new ObjectMapper().writeValueAsString(Map.of(
                    "mongoUri", System.getenv("DOCUMENT_PAGES_TEST_MONGODB_URI"),
                    "database", "d03_tenant_" + UUID.randomUUID().toString().replace("-", ""),
                    "documentToken", TOKEN, "origin", ORIGIN, "csrf", CSRF, "tenant", tenant,
                    "otherTenant", otherTenant, "course", course, "accounts", accounts));
            var command = new ProcessBuilder("node", "--import", "tsx", script.toString())
                    .directory(root.toFile()).redirectError(ProcessBuilder.Redirect.INHERIT);
            command.environment().put("TENANT_FIXTURE_CONFIG", config); // JSON survives an env value intact
            process = command.start();
            var output = new BufferedReader(new InputStreamReader(process.getInputStream(), StandardCharsets.UTF_8));
            String ready;
            try {
                ready = CompletableFuture.supplyAsync(() -> {
                    try { return output.readLine(); }
                    catch (IOException failure) { throw new UncheckedIOException(failure); }
                }).get(90, TimeUnit.SECONDS);
            } catch (Exception failure) {
                process.destroyForcibly();
                throw failure;
            }
            assertNotNull(ready, "Tenant fixture exited before listening");
            url = "http://127.0.0.1:" + new ObjectMapper().readTree(ready).path("port").asInt()
                    + "/internal/reporting/authorize";
        }

        @Override public void close() throws Exception {
            process.getOutputStream().close(); // the fixture drops its database on stdin EOF
            if (!process.waitFor(30, TimeUnit.SECONDS)) process.destroyForcibly().waitFor();
            assertEquals(0, process.exitValue(), "Tenant fixture failed to clean up");
        }
    }

    private void queueAndWait(DocumentsRepository docs, StringRedisTemplate redis, MongoTemplate mongo,
            Documents doc) throws Exception {
        docs.markQueued(doc);
        var event = new ObjectMapper().writeValueAsString(Map.of("event", DocumentContract.INGEST_EVENT,
                "eventVersion", 1, "tenantId", tenant, "courseId", course, "documentId", doc.documentId(),
                "documentVersion", doc.documentVersion(), "jobId", IngestionJobIds.forDocument(doc)));
        redis.<String, String>opsForStream().add(STREAM, Map.of("payload", event));
        var ready = new Document("_id", doc.documentId()).append("documentVersion", doc.documentVersion())
                .append("status", "COMPLETED").append("indexStatus", "READY");
        await().atMost(Duration.ofSeconds(120)).until(() -> mongo.getCollection("documents").countDocuments(ready) == 1);
    }

    private byte[] pdf() throws Exception {
        try (var pdf = new PDDocument(); var out = new ByteArrayOutputStream()) {
            var page = new PDPage();
            pdf.addPage(page);
            try (var text = new PDPageContentStream(pdf, page)) {
                text.beginText();
                text.setFont(new PDType1Font(Standard14Fonts.FontName.HELVETICA), 12);
                text.newLineAtOffset(50, 700);
                text.showText("Software testing lesson");
                text.endText();
            }
            pdf.save(out);
            return out.toByteArray();
        }
    }
}
