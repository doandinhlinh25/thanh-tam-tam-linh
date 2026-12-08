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
    static MongoTemplate mongo;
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
        transactions = new TransactionTemplate(new MongoTransactionManager(factory));
        mongo.indexOps("ingestion_attempts").ensureIndex(new Index().on("tenantId", Sort.Direction.ASC)
                .on("documentId", Sort.Direction.ASC).on("requestedBy", Sort.Direction.ASC).on("idempotencyKey", Sort.Direction.ASC)
                .unique().partial(org.springframework.data.mongodb.core.index.PartialIndexFilter.of(new Document("manual", true))).named("ops_retry_idempotency"));
    }
    @BeforeEach void setup() {
        tenant = "ops-" + UUID.randomUUID();
        IDocumentObjectStore store = new IDocumentObjectStore() {
            public void put(String key, byte[] data) {} public void remove(String key) {} public boolean exists(String key) { return true; }
        };
        operations = new DocumentOperationsService(mongo, transactions, store, true, true, true);
        lifecycle = new IngestionLifecycleService(mongo, transactions, operations, store);
    }
    @AfterAll static void close() throws Exception { if (factory != null) factory.destroy(); }
    @AfterEach void cleanup() {
        for (String collection : List.of("documents", "ingestion_jobs", "ingestion_attempts", "ingestion_outbox", "document_operation_audit"))
            mongo.remove(Query.query(Criteria.where("tenantId").is(tenant)), collection);
    }
    Document failed() {
        var row = new Document("_id", UUID.randomUUID().toString()).append("tenantId", tenant).append("courseId", "course")
                .append("status", "FAILED").append("failureCode", "INGESTION_FAILED").append("documentVersion", 1)
                .append("storageKey", tenant + "/original.pdf").append("fileName", "original.pdf").append("byteSize", 123).append("createdAt", new Date());
        mongo.insert(row, "documents"); return row;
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
        assertEquals(1, operations.document(tenant, "course", uploaded.documentId()).getInteger("documentVersion"));
        assertEquals(1, mongo.count(Query.query(Criteria.where("tenantId").is(tenant)), "ingestion_outbox"));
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

    @Test void tenantSearchUsesTrustedCourseScopeAndRequiresMatchingSelectedTenant() throws Exception {
        failed();
        var gateway = org.mockito.Mockito.mock(com.linh.document.services.authorization.ReportingAuthorizationGateway.class);
        var request = new org.springframework.mock.web.MockHttpServletRequest();
        request.addHeader("X-Tenant-Id", tenant);
        var scope = new com.fasterxml.jackson.databind.ObjectMapper().readTree(
                "{\"scopeFingerprint\":\"test-scope\",\"courses\":[{\"id\":\"course\"}]}");
        org.mockito.Mockito.when(gateway.authorize(request, tenant, null, false)).thenReturn(scope);
        var controller = new com.linh.document.controller.DocumentOperationsController(operations, gateway, mongo, "");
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
    }
    @Test void completedWithoutArtifactsOrExpiredLeaseIsRejected() {
        var row = failed(); var attempt = operations.reprocess(row, "actor", "lease");
        var lease = lifecycle.claim((String) attempt.get("jobId"), (String) attempt.get("attemptId"));
        assertThrows(DocumentException.class, () -> lifecycle.event((String) attempt.get("jobId"), (String) attempt.get("attemptId"),
                (String) lease.get("leaseToken"), "COMPLETED", 1, 1, null, false, (String) attempt.get("attemptId")));
        mongo.updateFirst(Query.query(Criteria.where("_id").is(attempt.get("attemptId"))), new Update().set("leaseUntil", new Date(0)), "ingestion_attempts");
        lifecycle.expireLeases();
        assertEquals("WORKER_LEASE_EXPIRED", operations.document(tenant, "course", row.getString("_id")).getString("failureCode"));
        assertThrows(DocumentException.class, () -> lifecycle.event((String) attempt.get("jobId"), (String) attempt.get("attemptId"),
                (String) lease.get("leaseToken"), "HEARTBEAT", null, null, null, false, null));
    }
    @Test void auditFailureRollsBackDocumentAttemptAndOutbox() {
        var row = failed();
        if (!mongo.collectionExists("document_operation_audit")) mongo.createCollection("document_operation_audit");
        mongo.executeCommand(new Document("collMod", "document_operation_audit")
                .append("validator", new Document("$jsonSchema", new Document("required", List.of("never_present_in_ops_audit")))).append("validationLevel", "strict"));
        try {
            assertThrows(DocumentException.class, () -> operations.reprocess(row, "actor", "rollback"));
            assertEquals("FAILED", operations.document(tenant, "course", row.getString("_id")).getString("status"));
            assertEquals(0, mongo.count(Query.query(Criteria.where("tenantId").is(tenant)), "ingestion_attempts"));
            assertEquals(0, mongo.count(Query.query(Criteria.where("tenantId").is(tenant)), "ingestion_outbox"));
        } finally {
            mongo.executeCommand(new Document("collMod", "document_operation_audit").append("validator", new Document()));
        }
    }
    @Test void committedFlagAloneCannotReplaceARealManifest() {
        var row = failed(); var attempt = operations.reprocess(row, "actor", "manifest");
        var lease = lifecycle.claim((String) attempt.get("jobId"), (String) attempt.get("attemptId"));
        IDocumentObjectStore missingManifest = new IDocumentObjectStore() {
            public void put(String key, byte[] data) {} public void remove(String key) {} public boolean exists(String key) { return false; }
        };
        var guarded = new IngestionLifecycleService(mongo, transactions, operations, missingManifest);
        var error = assertThrows(DocumentException.class, () -> guarded.event((String) attempt.get("jobId"), (String) attempt.get("attemptId"),
                (String) lease.get("leaseToken"), "COMPLETED", 1, 2, null, true, (String) attempt.get("attemptId")));
        assertEquals("ARTIFACTS_NOT_COMMITTED", error.code());
        assertEquals("PROCESSING", operations.document(tenant, "course", row.getString("_id")).getString("status"));
    }
}
