package com.linh.document.services.business;

import static org.junit.jupiter.api.Assertions.*;
import com.linh.document.exception.DocumentException;
import com.linh.document.services.storage.IDocumentObjectStore;
import java.net.URI;
import java.util.*;
import java.util.concurrent.*;
import org.bson.Document;
import org.junit.jupiter.api.*;
import org.springframework.data.mongodb.core.*;
import org.springframework.data.mongodb.MongoTransactionManager;
import org.springframework.data.mongodb.core.index.Index;
import org.springframework.data.domain.Sort;
import org.springframework.data.mongodb.core.query.*;
import org.springframework.transaction.support.TransactionTemplate;

/** Real replica-set state/race tests; fake storage boundary is explicit, not an ingestion E2E. */
class DocumentOperationsMongoTest {
    static SimpleMongoClientDatabaseFactory factory;
    static SimpleMongoClientDatabaseFactory schemaFactory;
    static MongoTemplate mongo;
    static MongoTemplate schemaMongo;
    static TransactionTemplate transactions;
    String tenant;
    DocumentOperationsService operations;
    IngestionLifecycleService lifecycle;
    @BeforeAll static void connect() {
        String uri = System.getenv("DOCUMENT_TEST_MONGODB_URI");
        Assumptions.assumeTrue(uri != null, "NOT RUN: native replica-set URI not configured");
        URI parsed = URI.create(uri);
        assertTrue(Set.of("127.0.0.1", "localhost").contains(parsed.getHost()));
        assertEquals("/document_sandbox", parsed.getPath());
        factory = new SimpleMongoClientDatabaseFactory(uri); mongo = new MongoTemplate(factory);
        String schemaUri = System.getenv("DOCUMENT_TEST_MONGODB_FIXTURE_URI");
        if (schemaUri != null) {
            var schemaAddress = URI.create(schemaUri);
            assertEquals(parsed.getHost(), schemaAddress.getHost());
            assertEquals(parsed.getPort(), schemaAddress.getPort());
            assertEquals(parsed.getPath(), schemaAddress.getPath());
            schemaFactory = new SimpleMongoClientDatabaseFactory(schemaUri);
            schemaMongo = new MongoTemplate(schemaFactory);
        } else schemaMongo = mongo;
        transactions = new TransactionTemplate(new MongoTransactionManager(factory));
        mongo.indexOps("ingestion_attempts").ensureIndex(new Index().on("tenantId", Sort.Direction.ASC)
                .on("documentId", Sort.Direction.ASC).on("requestedBy", Sort.Direction.ASC).on("idempotencyKey", Sort.Direction.ASC)
                .unique().partial(org.springframework.data.mongodb.core.index.PartialIndexFilter.of(new Document("manual", true))).named("ops_retry_idempotency"));
    }
    @BeforeEach void setup() {
        tenant = "ops-" + UUID.randomUUID();
        IDocumentObjectStore store = new IDocumentObjectStore() {
            public void put(String key, byte[] data) {} public void remove(String key) {} public boolean exists(String key) { return true; }
            /** {@inheritDoc} */
            public byte[] get(String key, long expectedBytes, long maxBytes) { throw new UnsupportedOperationException(); }
        };
        operations = new DocumentOperationsService(mongo, transactions, store, true, true, true);
        lifecycle = new IngestionLifecycleService(mongo, transactions, operations, store);
    }
    @AfterAll static void close() throws Exception {
        if (schemaFactory != null) schemaFactory.destroy();
        if (factory != null) factory.destroy();
    }
    @AfterEach void cleanup() {
        for (String collection : List.of("documents", "ingestion_jobs", "ingestion_attempts", "ingestion_outbox", "document_operation_audit", "notification_outbox", "extracted_pages"))
            mongo.remove(Query.query(Criteria.where("notification_outbox".equals(collection) ? "event.tenantId" : "tenantId").is(tenant)), collection);
    }
    Document failed() {
        var row = new Document("_id", UUID.randomUUID().toString()).append("tenantId", tenant).append("courseId", "course")
                .append("status", "FAILED").append("failureCode", "INGESTION_FAILED").append("documentVersion", 1)
                .append("storageKey", tenant + "/original.pdf").append("fileName", "original.pdf").append("byteSize", 123).append("createdAt", new Date());
        mongo.insert(row, "documents");
        String jobId = com.linh.document.utils.IngestionJobIds.forIdentity(row.getString("_id"), 1);
        Date verifiedAt = new Date();
        mongo.insert(new Document("_id", jobId).append("tenantId", tenant).append("documentId", row.getString("_id"))
                .append("documentVersion", 1).append("status", "FAILED").append("ingestionAuthority", "VERIFIED_LEGACY")
                .append("legacyProvenance", new Document("source", "VERIFIED_PRE_CUTOVER_RECORD").append("tenantId", tenant)
                        .append("documentId", row.getString("_id")).append("documentVersion", 1).append("jobId", jobId)
                        .append("recordId", "synthetic-test-" + jobId).append("verifiedBy", "test-fixture")
                        .append("verifiedAt", verifiedAt)), "ingestion_jobs");
        return row;
    }
    @Test void notificationTerminalIsAtomicAndReplayDoesNotDuplicate() {
        var row = failed();
        row.put("uploaderUserId", "a".repeat(24));
        mongo.save(row, "documents");
        var retry = operations.reprocess(row, "actor", "notification");
        String job = (String) retry.get("jobId"), attempt = (String) retry.get("attemptId");
        var notifications = new IngestionLifecycleService(mongo, transactions, operations, new IDocumentObjectStore() {
            public void put(String key, byte[] bytes) {} public void remove(String key) {} public boolean exists(String key) { return true; }
            public byte[] get(String key, long expectedBytes, long maxBytes) { throw new UnsupportedOperationException("notification lifecycle must not read object bytes"); }
        }, true);
        String lease = (String) notifications.claim(job, attempt).get("leaseToken");
        notifications.event(job, attempt, lease, "COMPLETED", 1, 2, null, true, attempt);
        notifications.event(job, attempt, lease, "COMPLETED", 1, 2, null, true, attempt);
        var queued = mongo.findById("document:" + attempt, Document.class, "notification_outbox");
        assertNotNull(queued);
        assertEquals("document.completed", queued.get("event", Document.class).getString("kind"));
        assertEquals("a".repeat(24), queued.get("event", Document.class).getString("recipientUserId"));
        assertFalse(queued.toJson().contains("leaseHash")); assertFalse(queued.toJson().contains("storageKey"));
        assertEquals(1, mongo.count(Query.query(Criteria.where("event.tenantId").is(tenant)), "notification_outbox"));
        var feed = new com.linh.document.controller.NotificationOutboxController(mongo, "fixture-notification-source-credential-32", true);
        var mapper = new com.fasterxml.jackson.databind.ObjectMapper();
        assertThrows(com.linh.document.exception.DocumentException.class, () -> feed.pending("Bearer wrong", mapper.createObjectNode()));
        var response = (Map<?, ?>) feed.pending("Bearer fixture-notification-source-credential-32", mapper.createObjectNode()).getBody();
        assertTrue(((List<?>) ((Map<?, ?>) response.get("data")).get("items")).stream().anyMatch(item -> ((Document) item).getString("id").equals("document:" + attempt)));
        var ack = mapper.createObjectNode().put("id", "document:" + attempt);
        feed.ack("Bearer fixture-notification-source-credential-32", ack);
        feed.ack("Bearer fixture-notification-source-credential-32", ack);
        assertTrue(mongo.findById("document:" + attempt, Document.class, "notification_outbox").getBoolean("sent"));
    }
    @Test void notificationInsertFailureRollsBackTerminalAndLeaseExpiryEmitsFailure() {
        var row = failed(); row.put("uploaderUserId", "a".repeat(24)); mongo.save(row, "documents");
        var retry = operations.reprocess(row, "actor", "notification-rollback");
        String job = (String) retry.get("jobId"), attempt = (String) retry.get("attemptId");
        var notifications = new IngestionLifecycleService(mongo, transactions, operations, new IDocumentObjectStore() {
            public void put(String key, byte[] bytes) {} public void remove(String key) {} public boolean exists(String key) { return true; }
            public byte[] get(String key, long expectedBytes, long maxBytes) { throw new UnsupportedOperationException("notification lifecycle must not read object bytes"); }
        }, true);
        String lease = (String) notifications.claim(job, attempt).get("leaseToken");
        mongo.insert(new Document("_id", "document:" + attempt), "notification_outbox");
        assertThrows(RuntimeException.class, () -> notifications.event(job, attempt, lease, "FAILED", null, null, "INGESTION_FAILED", false, null));
        assertEquals("PROCESSING", mongo.findById(attempt, Document.class, "ingestion_attempts").getString("status"));
        mongo.remove(Query.query(Criteria.where("_id").is("document:" + attempt)), "notification_outbox");
        mongo.updateFirst(Query.query(Criteria.where("_id").is(attempt)), new Update().set("leaseUntil", new Date(0)), "ingestion_attempts");
        notifications.expireLeases();
        assertEquals("document.failed", mongo.findById("document:" + attempt, Document.class, "notification_outbox").get("event", Document.class).getString("kind"));
    }
    @Test void retryReusesCanonicalJobCreatedByUpload() {
        var repository = new com.linh.document.repository.DocumentsRepository(mongo, transactions);
        repository.initializeIndexes();
        var input = new com.linh.document.entity.Documents(UUID.randomUUID().toString(), tenant, "course", "uploader",
                "normal-upload", "original.pdf", 123, "a".repeat(64), tenant + "/uploaded.pdf", "COURSE",
                "UPLOADED", 1, null, null, null, null);
        var uploaded = repository.createIfAbsent(input);
        repository.markQueued(uploaded);
        String jobId = com.linh.document.utils.IngestionJobIds.forDocument(uploaded);
        // Isolate reprocess routing from Redis transport; the HTTP integration test proves actual publication.
        mongo.getCollection("extraction_publication_intents").updateOne(new Document("_id", jobId),
                new Document("$set", new Document("state", "CONFIRMED")));
        mongo.updateFirst(Query.query(Criteria.where("_id").is(uploaded.documentId())),
                new Update().set("status", "FAILED").set("failureCode", "INGESTION_FAILED"), "documents");
        mongo.updateFirst(Query.query(Criteria.where("_id").is(jobId)), new Update().set("status", "FAILED"), "ingestion_jobs");
        var row = operations.document(tenant, "course", uploaded.documentId());
        var retry = operations.reprocess(row, "actor", "normal-retry");
        assertEquals(jobId, retry.get("jobId"));
        assertEquals(1, mongo.count(Query.query(Criteria.where("documentId").is(uploaded.documentId())), "ingestion_jobs"));
        var job = mongo.findById(jobId, Document.class, "ingestion_jobs");
        assertEquals("RETRY_PENDING", job.getString("status"));
        assertEquals(retry.get("attemptId"), job.getString("currentAttemptId"));
        var prepared = mongo.findById(retry.get("attemptId"), Document.class, "ingestion_attempts");
        assertEquals("D03_REGISTERED", prepared.getString("authority"));
        assertEquals("PREPARED", prepared.getString("status"));
        assertEquals(0, mongo.getCollection("extraction_message_attempts").find(new Document("_id", jobId))
                .first().getInteger("attemptCount"));
        assertThrows(DocumentException.class, () -> lifecycle.claim(jobId, (String) retry.get("attemptId")));
        assertEquals(0, mongo.getCollection("extraction_message_attempts").find(new Document("_id", jobId))
                .first().getInteger("attemptCount"));
        assertEquals(1, operations.document(tenant, "course", uploaded.documentId()).getInteger("documentVersion"));
        assertEquals(0, mongo.count(Query.query(Criteria.where("tenantId").is(tenant)), "ingestion_outbox"));
        assertEquals(retry, operations.reprocess(row, "actor", "normal-retry"));
    }
    @Test void searchCombinesCourseStatusLiteralTextAndStablePagination() {
        for (String id : List.of("a", "b", "hidden", "pending")) {
            mongo.insert(new Document("_id", tenant + id).append("tenantId", tenant)
                    .append("uploaderUserId", "test-uploader").append("idempotencyKey", id)
                    .append("storageKey", tenant + "/" + id + ".pdf")
                    .append("courseId", "hidden".equals(id) ? "unassigned" : "course")
                    .append("fileName", "Unit[1].pdf").append("createdAt", new Date(1000))
                    .append("status", "pending".equals(id) ? "RETRY_PENDING" : "COMPLETED"), "documents");
        }
        var first = operations.list(tenant, List.of("course"), "  UNIT[1]  ", "completed", 1, 1, null, null);
        assertEquals(2L, first.get("total")); assertEquals(2L, first.get("totalPages"));
        assertEquals(true, first.get("hasNextPage")); assertEquals(false, first.get("hasPreviousPage"));
        var items = (List<?>) first.get("items");
        assertEquals(tenant + "b", ((Map<?, ?>) items.get(0)).get("id"));
        var second = operations.list(tenant, List.of("course"), "Unit[1]", "completed", 2, 1, null, null);
        assertEquals(tenant + "a", ((Map<?, ?>) ((List<?>) second.get("items")).get(0)).get("id"));
        assertEquals(false, second.get("hasNextPage")); assertEquals(true, second.get("hasPreviousPage"));
        var beyond = operations.list(tenant, List.of("course"), "Unit[1]", "completed", 3, 1, null, null);
        assertEquals(List.of(), beyond.get("items")); assertEquals(2L, beyond.get("total"));
        assertEquals(1L, operations.list(tenant, List.of("course"), "", "pending", 1, 20, null, null).get("total"));
        assertEquals(0L, operations.list(tenant, List.of("course"), ".*", null, 1, 20, null, null).get("total"));
        assertEquals(0L, operations.list(tenant + "other", List.of("course"), "", null, 1, 20, null, null).get("total"));
        assertEquals(0L, operations.list(tenant, List.of(), "", null, 1, 20, null, null).get("totalPages"));
        assertThrows(DocumentException.class, () -> operations.list(tenant, List.of("course"), "", null, 0, 20, null, null));
        assertThrows(DocumentException.class, () -> operations.list(tenant, List.of("course"), "", null, 1, 101, null, null));
        assertThrows(DocumentException.class, () -> operations.list(tenant, List.of("course"), "", "invalid", 1, 20, null, null));
    }

    @Test void detailReadsExcerptFromActiveGenerationExtractedPages() {
        var row = new Document("_id", tenant + "doc").append("tenantId", tenant).append("courseId", "course")
                .append("uploaderUserId", "test-uploader").append("idempotencyKey", "excerpt")
                .append("storageKey", tenant + "/excerpt.pdf").append("fileName", "excerpt.pdf")
                .append("status", "COMPLETED").append("documentVersion", 2).append("activeGeneration", "op-active")
                .append("createdAt", new Date());
        mongo.insert(row, "documents");
        java.util.function.BiConsumer<Integer, Document> page = (number, fields) -> {
            var stored = new Document("tenantId", tenant).append("documentId", tenant + "doc").append("pageNumber", number)
                    .append("jobId", "job").append("createdAt", new Date());
            stored.putAll(fields);
            mongo.insert(stored, "extracted_pages");
        };
        page.accept(1, new Document("documentVersion", 2).append("extractionOperationId", "op-active").append("extractedText", "  Chương 1: Tham lam  "));
        page.accept(2, new Document("documentVersion", 2).append("extractionOperationId", "op-active").append("extractedText", "   "));
        page.accept(3, new Document("documentVersion", 2).append("extractionOperationId", "op-active").append("extractedText", "Bài toán đổi tiền"));
        page.accept(1, new Document("documentVersion", 1).append("extractionOperationId", "op-active").append("extractedText", "OLD VERSION"));
        page.accept(4, new Document("documentVersion", 2).append("extractionOperationId", "op-stale").append("extractedText", "STALE"));

        var detail = operations.detail(operations.document(tenant, "course", tenant + "doc"));
        assertEquals("Chương 1: Tham lam\n\nBài toán đổi tiền", detail.get("extractedText"));
        assertEquals(true, detail.get("excerptAvailable"));
        assertNull(DocumentOperationsService.publicDocument(row).get("extractedText"), "list/summary rows stay excerpt-free");

        mongo.remove(Query.query(Criteria.where("tenantId").is(tenant).and("documentVersion").is(2)), "extracted_pages");
        page.accept(1, new Document("documentVersion", 2).append("extractionOperationId", "op-active").append("extractedText", "a".repeat(3999) + "\uD83D\uDE00tail"));
        var bounded = (String) operations.detail(row).get("extractedText");
        assertEquals(3999, bounded.length(), "surrogate pair is not split at the limit");

        for (var status : List.of("PROCESSING", "FAILED")) {
            var other = new Document(row).append("status", status);
            assertNull(operations.detail(other).get("extractedText"));
            assertEquals(false, operations.detail(other).get("excerptAvailable"));
        }
        assertNull(operations.detail(new Document(row).append("activeGeneration", "op-other")).get("extractedText"));
        assertNull(operations.detail(new Document(row).append("deletedAt", new Date())).get("extractedText"));
        assertNull(operations.detail(new Document(row).append("tenantId", tenant + "x")).get("extractedText"));

        var worker = new Document(row).append("currentAttemptId", "op-active").append("artifactExcerpt", "worker excerpt");
        assertEquals("worker excerpt", operations.detail(worker).get("extractedText"), "trusted worker excerpt still wins");

        mongo.remove(Query.query(Criteria.where("tenantId").is(tenant).and("documentVersion").is(2)), "extracted_pages");
        for (int number = 1; number <= 3; number++)
            page.accept(number, new Document("documentVersion", 2).append("extractionOperationId", "op-active")
                    .append("extractedText", String.valueOf(number).repeat(1500)));
        var joined = (String) operations.detail(row).get("extractedText");
        assertEquals(DocumentOperationsService.EXCERPT_LIMIT, joined.length());
        assertEquals("1".repeat(1500) + "\n\n" + "2".repeat(1500) + "\n\n" + "3".repeat(996), joined);
    }

    @Test void courseDocumentDetailRouteReturnsCommittedExcerpt() throws Exception {
        mongo.insert(new Document("_id", tenant + "route").append("tenantId", tenant).append("courseId", "course")
                .append("uploaderUserId", "test-uploader").append("idempotencyKey", "route")
                .append("storageKey", tenant + "/route.pdf").append("fileName", "route.pdf").append("status", "COMPLETED")
                .append("documentVersion", 1).append("activeGeneration", "op-route").append("createdAt", new Date()), "documents");
        mongo.insert(new Document("tenantId", tenant).append("documentId", tenant + "route").append("documentVersion", 1)
                .append("pageNumber", 1).append("jobId", "job").append("extractionOperationId", "op-route")
                .append("extractedText", "Nội dung trang 1"), "extracted_pages");
        var gateway = org.mockito.Mockito.mock(com.linh.document.services.authorization.ReportingAuthorizationGateway.class);
        var request = new org.springframework.mock.web.MockHttpServletRequest();
        request.addHeader("X-Tenant-Id", tenant);
        var scope = new com.fasterxml.jackson.databind.ObjectMapper().readTree("{\"scopeFingerprint\":\"test-scope\"}");
        org.mockito.Mockito.when(gateway.authorize(request, tenant, "course", false)).thenReturn(scope);
        var controller = new com.linh.document.controller.DocumentOperationsController(operations, gateway, "", null, 1024, 512);
        var response = controller.detail("course", tenant + "route", request);
        assertEquals(200, response.getStatusCode().value());
        var data = (Map<?, ?>) ((com.linh.document.dto.response.ApiResponse<?>) response.getBody()).data();
        assertEquals("Nội dung trang 1", data.get("extractedText"));
        assertEquals(true, data.get("excerptAvailable"));
        var processing = (Map<?, ?>) ((com.linh.document.dto.response.ApiResponse<?>) controller
                .processing("course", tenant + "route", request).getBody()).data();
        assertFalse(processing.containsKey("extractedText"), "processing view is unchanged");
    }

    @Test void reportingSummaryExcludesDeletedDocuments() {
        Date deletedAt = new Date(5000);
        for (String id : List.of("queued", "completed", "explicit-null", "deleting", "deleted", "other-course")) {
            var row = new Document("_id", tenant + id).append("tenantId", tenant)
                    .append("uploaderUserId", "test-uploader").append("idempotencyKey", id)
                    .append("storageKey", tenant + "/" + id + ".pdf")
                    .append("courseId", "other-course".equals(id) ? "unassigned" : "course")
                    .append("fileName", id + ".pdf").append("createdAt", new Date(1000 + id.length()))
                    .append("status", switch (id) {
                        case "queued" -> "QUEUED";
                        case "deleting" -> "DELETING";
                        case "deleted" -> "DELETED";
                        default -> "COMPLETED";
                    });
            if (id.startsWith("delet")) row.append("deletedAt", deletedAt).append("updatedAt", deletedAt);
            if ("deleted".equals(id)) row.put("fileName", null);
            if ("explicit-null".equals(id)) row.append("deletedAt", null);
            mongo.insert(row, "documents");
        }
        String otherTenant = tenant + "-other";
        mongo.insert(new Document("_id", otherTenant + "doc").append("tenantId", otherTenant).append("courseId", "course")
                .append("uploaderUserId", "test-uploader").append("idempotencyKey", "other-tenant")
                .append("storageKey", otherTenant + "/doc.pdf").append("fileName", "doc.pdf")
                .append("createdAt", new Date(1000)).append("status", "COMPLETED"), "documents");
        try {
            var summary = operations.reportingSummary(tenant, List.of("course"), null, null, 10);
            assertEquals(3L, summary.get("total"));
            assertEquals(Map.of("pending", 1L, "processing", 0L, "completed", 2L, "failed", 0L), summary.get("byStatus"));
            var recent = (List<?>) summary.get("recentDocuments");
            assertEquals(Set.of(tenant + "queued", tenant + "completed", tenant + "explicit-null"),
                    recent.stream().map(item -> ((Map<?, ?>) item).get("id")).collect(java.util.stream.Collectors.toSet()));
            assertTrue(recent.stream().allMatch(item -> ((Map<?, ?>) item).get("fileName") != null));
            assertEquals(0L, operations.reportingSummary(tenant, List.of("course"), java.time.Instant.ofEpochMilli(2000), null, 10).get("total"));
            assertEquals(0L, operations.reportingSummary(tenant, List.of(), null, null, 10).get("total"));
        } finally {
            mongo.remove(Query.query(Criteria.where("tenantId").is(otherTenant)), "documents");
        }
    }

    @Test void courseDocumentContentReturnsVerifiedOriginalPdfToCourseReaders() throws Exception {
        String course = "c".repeat(24);
        byte[] pdf = "%PDF-1.7 course original".getBytes(java.nio.charset.StandardCharsets.UTF_8);
        String checksum = java.util.HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(pdf));
        var row = new Document("_id", tenant + "src").append("tenantId", tenant).append("courseId", course)
                .append("uploaderUserId", "test-uploader").append("idempotencyKey", "content")
                .append("storageKey", tenant + "/" + course + "/src/1.pdf").append("fileName", "Bài 6 - Tham lam.pdf")
                .append("byteSize", (long) pdf.length).append("checksumSha256", checksum).append("documentVersion", 1)
                .append("status", "FAILED").append("createdAt", new Date());
        mongo.insert(row, "documents");
        var stored = new java.util.concurrent.ConcurrentHashMap<String, byte[]>(Map.of(row.getString("storageKey"), pdf));
        java.util.function.Consumer<String> duringRead = key -> {};
        var hook = new java.util.concurrent.atomic.AtomicReference<>(duringRead);
        IDocumentObjectStore store = new IDocumentObjectStore() {
            public void put(String key, byte[] data) { stored.put(key, data); }
            public void remove(String key) { stored.remove(key); }
            public byte[] get(String key, long expectedBytes, long maxBytes) {
                assertTrue(expectedBytes <= maxBytes);
                hook.get().accept(key);
                byte[] value = stored.get(key);
                if (value == null || value.length != expectedBytes) throw new DocumentException(
                        org.springframework.http.HttpStatus.SERVICE_UNAVAILABLE, "DOCUMENT_STORAGE_UNAVAILABLE", "missing");
                return value;
            }
        };
        var gateway = org.mockito.Mockito.mock(com.linh.document.services.authorization.ReportingAuthorizationGateway.class);
        var request = new org.springframework.mock.web.MockHttpServletRequest();
        request.addHeader("X-Tenant-Id", tenant);
        var scope = new com.fasterxml.jackson.databind.ObjectMapper().readTree("{\"scopeFingerprint\":\"test-scope\"}");
        org.mockito.Mockito.when(gateway.authorize(request, tenant, course, false)).thenReturn(scope);
        var controller = new com.linh.document.controller.DocumentOperationsController(operations, gateway, "", store, 512, 1024);

        var response = controller.content(course, tenant + "src", request);
        assertEquals(200, response.getStatusCode().value());
        assertArrayEquals(pdf, response.getBody());
        assertEquals("application/pdf", response.getHeaders().getContentType().toString());
        assertEquals("no-store", response.getHeaders().getCacheControl());
        assertEquals("nosniff", response.getHeaders().getFirst("X-Content-Type-Options"));
        assertEquals("sandbox; default-src 'none'", response.getHeaders().getFirst("Content-Security-Policy"));
        var disposition = response.getHeaders().getContentDisposition();
        assertTrue(disposition.isInline());
        assertEquals("Bài 6 - Tham lam.pdf", disposition.getFilename());
        org.mockito.Mockito.verify(gateway, org.mockito.Mockito.times(2)).authorize(request, tenant, course, false);

        java.util.function.Function<org.junit.jupiter.api.function.Executable, String> code = call -> assertThrows(DocumentException.class, call).code();
        assertEquals("RESOURCE_NOT_FOUND", code.apply(() -> controller.content(course, tenant + "missing", request)));
        assertEquals("RESOURCE_NOT_FOUND", code.apply(() -> controller.content("d".repeat(24), tenant + "src", request)));

        var other = new org.springframework.mock.web.MockHttpServletRequest();
        other.addHeader("X-Tenant-Id", tenant + "x");
        org.mockito.Mockito.when(gateway.authorize(other, tenant + "x", course, false)).thenReturn(scope);
        assertEquals("RESOURCE_NOT_FOUND", code.apply(() -> controller.content(course, tenant + "src", other)));

        var query = new org.springframework.mock.web.MockHttpServletRequest();
        query.addHeader("X-Tenant-Id", tenant); query.setQueryString("download=1");
        assertEquals("VALIDATION_FAILED", code.apply(() -> controller.content(course, tenant + "src", query)));

        var delegated = new org.springframework.mock.web.MockHttpServletRequest();
        delegated.addHeader("X-Tenant-Id", tenant); delegated.addHeader("X-Actor-Delegation", "ad1_" + "a".repeat(43));
        assertEquals("ACCESS_DENIED", code.apply(() -> controller.content(course, tenant + "src", delegated)));
        org.mockito.Mockito.verify(gateway, org.mockito.Mockito.never()).authorize(delegated, tenant, course, false);

        stored.remove(row.getString("storageKey"));
        assertEquals("DOCUMENT_STORAGE_UNAVAILABLE", code.apply(() -> controller.content(course, tenant + "src", request)));
        stored.put(row.getString("storageKey"), pdf);

        stored.put(row.getString("storageKey"), "%PDF-1.7 course tampered".getBytes(java.nio.charset.StandardCharsets.UTF_8));
        assertEquals("DOCUMENT_STORAGE_UNAVAILABLE", code.apply(() -> controller.content(course, tenant + "src", request)));
        stored.put(row.getString("storageKey"), pdf);

        hook.set(key -> mongo.updateFirst(Query.query(Criteria.where("_id").is(tenant + "src")),
                new Update().set("documentVersion", 2).set("storageKey", key + ".v2"), "documents"));
        assertEquals("VERSION_CONFLICT", code.apply(() -> controller.content(course, tenant + "src", request)));
        hook.set(key -> {});
        mongo.updateFirst(Query.query(Criteria.where("_id").is(tenant + "src")),
                new Update().set("documentVersion", 1).set("storageKey", row.getString("storageKey")), "documents");

        hook.set(key -> mongo.updateFirst(Query.query(Criteria.where("_id").is(tenant + "src")),
                new Update().set("status", "DELETING").set("deletedAt", new Date()), "documents"));
        assertEquals("RESOURCE_NOT_FOUND", code.apply(() -> controller.content(course, tenant + "src", request)));
        hook.set(key -> {});
        mongo.updateFirst(Query.query(Criteria.where("_id").is(tenant + "src")),
                new Update().set("status", "FAILED").unset("deletedAt"), "documents");

        var changed = new com.fasterxml.jackson.databind.ObjectMapper().readTree("{\"scopeFingerprint\":\"other-scope\"}");
        org.mockito.Mockito.when(gateway.authorize(request, tenant, course, false)).thenReturn(scope, changed);
        assertEquals("ACCESS_DENIED", code.apply(() -> controller.content(course, tenant + "src", request)));

        org.mockito.Mockito.when(gateway.authorize(request, tenant, course, false)).thenReturn(scope);
        mongo.updateFirst(Query.query(Criteria.where("_id").is(tenant + "src")), new Update().set("byteSize", 4096L), "documents");
        assertEquals("DOCUMENT_SOURCE_MISSING", code.apply(() -> controller.content(course, tenant + "src", request)));
        mongo.updateFirst(Query.query(Criteria.where("_id").is(tenant + "src")), new Update().unset("checksumSha256").set("byteSize", (long) pdf.length), "documents");
        assertEquals("DOCUMENT_SOURCE_MISSING", code.apply(() -> controller.content(course, tenant + "src", request)));
    }

    @Test void tenantSearchUsesTrustedCourseScopeAndRequiresMatchingSelectedTenant() throws Exception {
        failed();
        var gateway = org.mockito.Mockito.mock(com.linh.document.services.authorization.ReportingAuthorizationGateway.class);
        var request = new org.springframework.mock.web.MockHttpServletRequest();
        request.addHeader("X-Tenant-Id", tenant);
        var scope = new com.fasterxml.jackson.databind.ObjectMapper().readTree(
                "{\"scopeFingerprint\":\"test-scope\",\"courses\":[{\"id\":\"course\"}]}");
        org.mockito.Mockito.when(gateway.authorize(request, tenant, null, false)).thenReturn(scope);
        var controller = new com.linh.document.controller.DocumentOperationsController(operations, gateway, "", null, 1024, 512);
        var response = controller.tenantList(tenant, request, null, "original", "failed", 1, 10);
        assertEquals(200, response.getStatusCode().value());
        assertEquals("no-store", response.getHeaders().getCacheControl());
        org.mockito.Mockito.verify(gateway, org.mockito.Mockito.times(2)).authorize(request, tenant, null, false);
        var mismatch = assertThrows(DocumentException.class,
                () -> controller.tenantList(tenant + "other", request, null, "", null, 1, 20));
        assertEquals("VALIDATION_FAILED", mismatch.code());
        org.mockito.Mockito.verifyNoMoreInteractions(gateway);
    }
    @Test void concurrentSameKeyHasOneDurableAttemptAndOutbox() throws Exception {
        var row = failed();
        try (var pool = Executors.newFixedThreadPool(4)) {
            List<Callable<Map<String, Object>>> calls = new ArrayList<>();
            for (int count = 0; count < 4; count++) calls.add(() -> operations.reprocess(row, "actor", "same-key"));
            Set<Object> attempts = new HashSet<>();
            for (var result : pool.invokeAll(calls)) attempts.add(result.get().get("attemptId"));
            assertEquals(1, attempts.size());
        }
        assertEquals(1, mongo.count(Query.query(Criteria.where("tenantId").is(tenant)), "ingestion_attempts"));
        assertEquals(1, mongo.count(Query.query(Criteria.where("tenantId").is(tenant)), "ingestion_outbox"));
        var current = operations.document(tenant, "course", row.getString("_id"));
        assertEquals("RETRY_PENDING", current.getString("status"));
        assertEquals(1, current.getInteger("documentVersion"));
        assertFalse(DocumentOperationsService.publicDocument(current).containsKey("storageKey"));
    }
    @Test void processingTracksStagesFailureAndRetryWithoutOldArtifactsOrSecrets() {
        var row = failed();
        mongo.updateFirst(Query.query(Criteria.where("_id").is(row.getString("_id"))),
                new Update().set("finishedAt", new Date(1000)).set("pageCount", 10).set("chunkCount", 30).set("artifactExcerpt", "old excerpt"), "documents");
        var accepted = operations.reprocess(row, "actor", "tracking");
        var current = operations.document(tenant, "course", row.getString("_id"));
        assertNull(current.get("finishedAt")); assertNull(current.get("pageCount")); assertNull(current.get("chunkCount"));
        assertNull(current.get("artifactExcerpt"));
        var pending = operations.processing(current);
        assertNull(pending.get("progress")); assertEquals(5, pending.get("pollAfterSeconds"));
        assertEquals("RETRY_PENDING", ((Map<?, ?>) pending.get("job")).get("status"));
        assertEquals("PENDING", ((Map<?, ?>) pending.get("dispatch")).get("status"));
        String job = (String) accepted.get("jobId"), attempt = (String) accepted.get("attemptId");
        mongo.updateFirst(Query.query(Criteria.where("_id").is(attempt)), new Update().set("status", "BLOCKED")
                .set("dispatchFailures", 20).set("safeFailureCode", "DISPATCH_DELAYED").set("claimOwner", "private-owner"), "ingestion_outbox");
        var blocked = (Map<?, ?>) operations.processing(current).get("dispatch");
        assertEquals("BLOCKED", blocked.get("status")); assertNull(blocked.get("nextRetryAt"));
        assertEquals("DISPATCH_DELAYED", ((Map<?, ?>) blocked.get("error")).get("reasonCode"));
        assertFalse(blocked.containsKey("claimOwner"));
        mongo.updateFirst(Query.query(Criteria.where("_id").is(attempt)), new Update().set("status", "SENT"), "ingestion_outbox");
        assertNull(((Map<?, ?>) operations.processing(current).get("dispatch")).get("error"));
        var lease = lifecycle.claim(job, attempt);
        String token = (String) lease.get("leaseToken");
        lifecycle.event(job, attempt, token, "HEARTBEAT", null, null, null, false, null, null, "embedding");
        var running = operations.processing(operations.document(tenant, "course", row.getString("_id")));
        var view = (Map<?, ?>) running.get("attempt");
        assertEquals("embedding", view.get("stage")); assertEquals(false, view.get("leaseExpired"));
        assertNotNull(view.get("leaseExpiresAt")); assertFalse(view.containsKey("leaseHash")); assertFalse(view.containsKey("leaseToken"));
        assertThrows(DocumentException.class, () -> lifecycle.event(job, attempt, token, "HEARTBEAT", null, null, null, false, null, null, "extracting"));
        assertThrows(DocumentException.class, () -> lifecycle.event(job, attempt, token, "HEARTBEAT", null, null, null, false, null, null, "secret://unknown-stage"));
        lifecycle.event(job, attempt, token, "FAILED", null, null, "UNSUPPORTED_FORMAT", false, null);
        var failedView = operations.processing(operations.document(tenant, "course", row.getString("_id")));
        assertEquals(0, failedView.get("pollAfterSeconds"));
        var error = (Map<?, ?>) ((Map<?, ?>) failedView.get("attempt")).get("error");
        assertEquals("UNSUPPORTED_FORMAT", error.get("reasonCode")); assertEquals(false, error.get("retryable"));
        assertEquals(false, ((Map<?, ?>) failedView.get("reprocess")).get("stateEligible"));
        assertEquals(attempt, operations.reprocess(row, "actor", "tracking").get("attemptId"));
        assertEquals(true, lifecycle.event(job, attempt, token, "FAILED", null, null, "UNSUPPORTED_FORMAT", false, null).get("accepted"));
    }

    @Test void initialQueuedJobIsVisibleBeforeAnyWorkerClaim() {
        var row = failed();
        mongo.updateFirst(Query.query(Criteria.where("_id").is(row.getString("_id"))), new Update().set("status", "QUEUED").unset("failureCode"), "documents");
        String job = com.linh.document.utils.IngestionJobIds.forIdentity(row.getString("_id"), 1);
        mongo.updateFirst(Query.query(Criteria.where("_id").is(job)), new Update().set("status", "QUEUED"), "ingestion_jobs");
        var queued = operations.processing(operations.document(tenant, "course", row.getString("_id")));
        assertNull(queued.get("attempt")); assertNull(queued.get("dispatch"));
        assertEquals(job, ((Map<?, ?>) queued.get("job")).get("jobId"));
        var claim = lifecycle.claim(job, null);
        assertNotNull(claim.get("queuedAt"));
    }

    @Test void unknownAuthorityCannotReprocessOrClaim() {
        var row = failed();
        String job = com.linh.document.utils.IngestionJobIds.forIdentity(row.getString("_id"), 1);
        mongo.updateFirst(Query.query(Criteria.where("_id").is(job)), new Update().unset("ingestionAuthority")
                .unset("legacyProvenance"), "ingestion_jobs");
        assertEquals("PROCESSING_CONFLICT", assertThrows(DocumentException.class,
                () -> operations.reprocess(row, "actor", "unknown-authority")).code());
        assertEquals("PROCESSING_CONFLICT", assertThrows(DocumentException.class,
                () -> lifecycle.claim(job, null)).code());
        assertEquals(0, mongo.count(Query.query(Criteria.where("jobId").is(job)), "ingestion_attempts"));
        assertEquals(0, mongo.count(Query.query(Criteria.where("jobId").is(job)), "ingestion_outbox"));
    }

    @Test void processingDoesNotReadAttemptOrOutboxFromAnotherDocument() {
        var row = failed();
        String alien = "alien-" + tenant;
        for (String collection : List.of("ingestion_attempts", "ingestion_outbox"))
            mongo.insert(new Document("_id", alien).append("tenantId", tenant).append("documentId", "another-document")
                    .append("documentVersion", 1).append("status", "PROCESSING"), collection);
        mongo.updateFirst(Query.query(Criteria.where("_id").is(row.getString("_id"))), new Update().set("currentAttemptId", alien), "documents");
        var view = operations.processing(operations.document(tenant, "course", row.getString("_id")));
        assertNull(view.get("attempt")); assertNull(view.get("dispatch"));
    }

    @Test void disabledWorkerAndMissingSourceNeverCreateDurableRetry() {
        var row = failed();
        IDocumentObjectStore missing = new IDocumentObjectStore() {
            public void put(String key, byte[] data) {} public void remove(String key) {} public boolean exists(String key) { return false; }
            /** {@inheritDoc} */
            public byte[] get(String key, long expectedBytes, long maxBytes) { throw new UnsupportedOperationException(); }
        };
        var gated = new DocumentOperationsService(mongo, transactions, missing, true, true, false);
        assertEquals(false, ((Map<?, ?>) gated.processing(row).get("reprocess")).get("enabled"));
        assertEquals("FEATURE_DISABLED", assertThrows(DocumentException.class, () -> gated.reprocess(row, "actor", "gate")).code());
        var sourceCheck = new DocumentOperationsService(mongo, transactions, missing, true, true, true);
        assertEquals("DOCUMENT_SOURCE_MISSING", assertThrows(DocumentException.class, () -> sourceCheck.reprocess(row, "actor", "missing")).code());
        assertEquals(0, mongo.count(Query.query(Criteria.where("tenantId").is(tenant)), "ingestion_attempts"));
        assertEquals(0, mongo.count(Query.query(Criteria.where("tenantId").is(tenant)), "ingestion_outbox"));
    }

    @Test void retryRateLimitStillAllowsExactIdempotentReplay() {
        var row = failed();
        Object first = null;
        for (int index = 0; index < 3; index++) {
            var accepted = operations.reprocess(row, "actor", "rate-" + index);
            if (index == 0) first = accepted.get("attemptId");
            var lease = lifecycle.claim((String) accepted.get("jobId"), (String) accepted.get("attemptId"));
            lifecycle.event((String) accepted.get("jobId"), (String) accepted.get("attemptId"), (String) lease.get("leaseToken"),
                    "FAILED", null, null, "INGESTION_FAILED", false, null);
        }
        var limited = assertThrows(DocumentException.class, () -> operations.reprocess(row, "actor", "rate-next"));
        assertEquals("RETRY_RATE_LIMITED", limited.code());
        assertEquals(first, operations.reprocess(row, "actor", "rate-0").get("attemptId"));
    }
    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.ValueSource(strings = {"DELETING", "DELETED"})
    void deletionFencesPendingClaim(String status) {
        var row = failed();
        var pending = operations.reprocess(row, "actor", "pending-delete");
        mongo.updateFirst(Query.query(Criteria.where("_id").is(row.get("_id"))),
                new Update().set("status", status), "documents");
        var conflict = assertThrows(DocumentException.class, () ->
                lifecycle.claim((String) pending.get("jobId"), (String) pending.get("attemptId")));
        assertEquals("PROCESSING_CONFLICT", conflict.code());
        assertEquals(status, mongo.findById(row.get("_id"), Document.class, "documents").getString("status"));
    }

    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.ValueSource(strings = {"DELETING", "DELETED"})
    void deletionFencesExistingLeaseAndGenerationActivation(String status) {
        var row = failed();
        var pending = operations.reprocess(row, "actor", "active-delete");
        String job = (String) pending.get("jobId");
        String attempt = (String) pending.get("attemptId");
        String lease = (String) lifecycle.claim(job, attempt).get("leaseToken");
        mongo.updateFirst(Query.query(Criteria.where("_id").is(row.get("_id"))),
                new Update().set("status", status), "documents");
        assertThrows(DocumentException.class, () ->
                lifecycle.event(job, attempt, lease, "COMPLETED", 1, 2, null, true, attempt));
        assertThrows(DocumentException.class, () ->
                lifecycle.event(job, attempt, lease, "HEARTBEAT", null, null, null, false, null));
        assertThrows(DocumentException.class, () ->
                lifecycle.event(job, attempt, lease, "FAILED", null, null, "INGESTION_FAILED", false, null));
        var document = mongo.findById(row.get("_id"), Document.class, "documents");
        assertEquals(status, document.getString("status"));
        assertFalse(document.containsKey("activeGeneration"));
        assertEquals("PROCESSING", mongo.findById(attempt, Document.class, "ingestion_attempts").getString("status"));
    }

    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.ValueSource(strings = {"DELETING", "DELETED"})
    void expiredLeaseDoesNotNotifyForDeletedDocument(String status) {
        var row = failed();
        row.put("uploaderUserId", "b".repeat(24));
        mongo.save(row, "documents");
        var retry = operations.reprocess(row, "actor", "expired-delete");
        String attempt = (String) retry.get("attemptId");
        var notifications = new IngestionLifecycleService(mongo, transactions, operations, new IDocumentObjectStore() {
            public void put(String key, byte[] bytes) {} public void remove(String key) {} public boolean exists(String key) { return true; }
            public byte[] get(String key, long expectedBytes, long maxBytes) { throw new UnsupportedOperationException(); }
        }, true);
        notifications.claim((String) retry.get("jobId"), attempt);
        mongo.updateFirst(Query.query(Criteria.where("_id").is(row.get("_id"))),
                new Update().set("status", status), "documents");
        mongo.updateFirst(Query.query(Criteria.where("_id").is(attempt)),
                new Update().set("leaseUntil", new Date(0)), "ingestion_attempts");
        notifications.expireLeases();
        assertEquals("FAILED", mongo.findById(attempt, Document.class, "ingestion_attempts").getString("status"));
        assertEquals(status, mongo.findById(row.get("_id"), Document.class, "documents").getString("status"));
        assertNull(mongo.findById("document:" + attempt, Document.class, "notification_outbox"));
    }

    @Test void deletionDuringManifestReadCannotActivateGeneration() {
        var row = failed();
        var pending = operations.reprocess(row, "actor", "manifest-race");
        String job = (String) pending.get("jobId");
        String attempt = (String) pending.get("attemptId");
        String lease = (String) lifecycle.claim(job, attempt).get("leaseToken");
        var storage = org.mockito.Mockito.mock(IDocumentObjectStore.class);
        org.mockito.Mockito.when(storage.exists(org.mockito.ArgumentMatchers.anyString())).thenAnswer(call -> {
            mongo.updateFirst(Query.query(Criteria.where("_id").is(row.get("_id"))),
                    new Update().set("status", "DELETING"), "documents");
            return true;
        });
        var worker = new IngestionLifecycleService(mongo, transactions, operations, storage);
        assertThrows(DocumentException.class, () ->
                worker.event(job, attempt, lease, "COMPLETED", 1, 2, null, true, attempt));
        var document = mongo.findById(row.get("_id"), Document.class, "documents");
        assertEquals("DELETING", document.getString("status"));
        assertFalse(document.containsKey("activeGeneration"));
        assertEquals("PROCESSING", mongo.findById(job, Document.class, "ingestion_jobs").getString("status"));
    }

    @Test void staleWorkerCannotOverwriteANewerAttempt() {
        var row = failed();
        var first = operations.reprocess(row, "actor", "first");
        var lease = lifecycle.claim((String) first.get("jobId"), (String) first.get("attemptId"));
        lifecycle.event((String) first.get("jobId"), (String) first.get("attemptId"), (String) lease.get("leaseToken"), "FAILED", null, null, "INGESTION_FAILED", false, null);
        var second = operations.reprocess(row, "actor", "second");
        assertNotEquals(first.get("attemptId"), second.get("attemptId"));
        assertThrows(DocumentException.class, () -> lifecycle.event((String) first.get("jobId"), (String) first.get("attemptId"),
                (String) lease.get("leaseToken"), "HEARTBEAT", null, null, null, false, null));
        var claimed = lifecycle.claim((String) second.get("jobId"), (String) second.get("attemptId"));
        lifecycle.event((String) second.get("jobId"), (String) second.get("attemptId"), (String) claimed.get("leaseToken"),
                "COMPLETED", 2, 4, null, true, (String) second.get("attemptId"), "Committed artifact excerpt");
        assertEquals("COMPLETED", operations.document(tenant, "course", row.getString("_id")).getString("status"));
        assertEquals("Committed artifact excerpt", DocumentOperationsService.publicDocument(operations.document(tenant, "course", row.getString("_id"))).get("extractedText"));
        var done = operations.processing(operations.document(tenant, "course", row.getString("_id")));
        assertEquals(0, done.get("pollAfterSeconds"));
        assertEquals(2, ((Map<?, ?>) done.get("attempt")).get("pageCount"));
        assertEquals(4, ((Map<?, ?>) done.get("attempt")).get("chunkCount"));
    }
    @Test void completedWithoutArtifactsOrExpiredLeaseIsRejected() {
        var row = failed(); var attempt = operations.reprocess(row, "actor", "lease");
        var lease = lifecycle.claim((String) attempt.get("jobId"), (String) attempt.get("attemptId"));
        assertThrows(DocumentException.class, () -> lifecycle.event((String) attempt.get("jobId"), (String) attempt.get("attemptId"),
                (String) lease.get("leaseToken"), "COMPLETED", 1, 1, null, false, (String) attempt.get("attemptId")));
        mongo.updateFirst(Query.query(Criteria.where("_id").is(attempt.get("attemptId"))), new Update().set("leaseUntil", new Date(0)), "ingestion_attempts");
        var stalled = operations.processing(operations.document(tenant, "course", row.getString("_id")));
        assertEquals(true, ((Map<?, ?>) stalled.get("attempt")).get("leaseExpired"));
        lifecycle.expireLeases();
        assertEquals("WORKER_LEASE_EXPIRED", operations.document(tenant, "course", row.getString("_id")).getString("failureCode"));
        var expired = operations.processing(operations.document(tenant, "course", row.getString("_id")));
        assertEquals("WORKER_LEASE_EXPIRED", ((Map<?, ?>) ((Map<?, ?>) expired.get("attempt")).get("error")).get("reasonCode"));
        assertNotNull(((Map<?, ?>) expired.get("document")).get("finishedAt"));
        assertThrows(DocumentException.class, () -> lifecycle.event((String) attempt.get("jobId"), (String) attempt.get("attemptId"),
                (String) lease.get("leaseToken"), "HEARTBEAT", null, null, null, false, null));
    }
    @Test void auditFailureRollsBackDocumentAttemptAndOutbox() {
        var row = failed();
        if (!mongo.collectionExists("document_operation_audit")) mongo.createCollection("document_operation_audit");
        schemaMongo.executeCommand(new Document("collMod", "document_operation_audit")
                .append("validator", new Document("$jsonSchema", new Document("required", List.of("never_present_in_ops_audit")))).append("validationLevel", "strict"));
        try {
            assertThrows(DocumentException.class, () -> operations.reprocess(row, "actor", "rollback"));
            assertEquals("FAILED", operations.document(tenant, "course", row.getString("_id")).getString("status"));
            assertEquals(0, mongo.count(Query.query(Criteria.where("tenantId").is(tenant)), "ingestion_attempts"));
            assertEquals(0, mongo.count(Query.query(Criteria.where("tenantId").is(tenant)), "ingestion_outbox"));
        } finally {
            schemaMongo.executeCommand(new Document("collMod", "document_operation_audit").append("validator", new Document()));
        }
    }
    @Test void committedFlagAloneCannotReplaceARealManifest() {
        var row = failed(); var attempt = operations.reprocess(row, "actor", "manifest");
        var lease = lifecycle.claim((String) attempt.get("jobId"), (String) attempt.get("attemptId"));
        IDocumentObjectStore missingManifest = new IDocumentObjectStore() {
            public void put(String key, byte[] data) {} public void remove(String key) {} public boolean exists(String key) { return false; }
            /** {@inheritDoc} */
            public byte[] get(String key, long expectedBytes, long maxBytes) { throw new UnsupportedOperationException(); }
        };
        var guarded = new IngestionLifecycleService(mongo, transactions, operations, missingManifest);
        var error = assertThrows(DocumentException.class, () -> guarded.event((String) attempt.get("jobId"), (String) attempt.get("attemptId"),
                (String) lease.get("leaseToken"), "COMPLETED", 1, 2, null, true, (String) attempt.get("attemptId")));
        assertEquals("ARTIFACTS_NOT_COMMITTED", error.code());
        assertEquals("PROCESSING", operations.document(tenant, "course", row.getString("_id")).getString("status"));
    }
}
