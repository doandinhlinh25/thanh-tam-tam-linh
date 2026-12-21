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
import org.springframework.data.mongodb.core.query.*;
import org.springframework.transaction.support.TransactionTemplate;

/** Real replica-set transactions and races; storage and vector owner remain explicit test adapters. */
class DocumentVersionMongoTest {
    static SimpleMongoClientDatabaseFactory factory;
    static MongoTemplate mongo;
    static TransactionTemplate tx;
    String tenant, id, source;
    final String course = "b".repeat(24), actor = "c".repeat(24);
    final byte[] pdf = "%PDF-version-one".getBytes(java.nio.charset.StandardCharsets.US_ASCII);
    Store store;
    DocumentVersionService versions;
    DocumentVersionCleanup cleanup;
    DocumentOperationsService operations;
    DocumentVersionPublication publication;
    boolean queueConfirmed;
    int publicationSends;
    Runnable publicationHook;
    static class Store implements IDocumentObjectStore {
        final Map<String, byte[]> blobs = new ConcurrentHashMap<>();
        int puts;
        boolean failPut, failDelete;
        public synchronized void put(String key, byte[] bytes) { puts++; if (failPut) throw new IllegalStateException("storage offline"); blobs.put(key, bytes.clone()); }
        public void remove(String key) { if (failDelete) throw new IllegalStateException("storage offline"); blobs.remove(key); }
        public boolean exists(String key) { return blobs.containsKey(key); }
        public byte[] get(String key, long expectedBytes, long maxBytes) {
            byte[] bytes = blobs.get(key);
            if (bytes == null || expectedBytes <= 0 || maxBytes <= 0
                    || bytes.length != expectedBytes || bytes.length > maxBytes) {
                throw new IllegalStateException("source missing/size mismatch/oversized");
            }
            return bytes.clone();
        }
        public byte[] read(String key, int limit) { byte[] bytes = blobs.get(key); if (bytes == null || bytes.length > limit) throw new IllegalStateException("source missing/oversized"); return bytes.clone(); }
        public boolean removePrefix(String prefix) { if (failDelete) throw new IllegalStateException("storage offline"); blobs.keySet().removeIf(key -> key.startsWith(prefix)); return true; }
    }
    @BeforeAll static void connect() {
        String uri = System.getenv("DOCUMENT_TEST_MONGODB_URI");
        Assumptions.assumeTrue(uri != null, "NOT RUN: native replica-set URI not configured");
        var parsed = URI.create(uri); assertTrue(Set.of("127.0.0.1", "localhost").contains(parsed.getHost()));
        assertEquals("/document_sandbox", parsed.getPath());
        factory = new SimpleMongoClientDatabaseFactory(uri); mongo = new MongoTemplate(factory);
        tx = new TransactionTemplate(new MongoTransactionManager(factory));
        new com.linh.document.repository.DocumentsRepository(mongo, tx).initializeIndexes();
        mongo.indexOps("document_versions").ensureIndex(new org.springframework.data.mongodb.core.index.Index().on("tenantId", org.springframework.data.domain.Sort.Direction.ASC)
                .on("courseId", org.springframework.data.domain.Sort.Direction.ASC).on("documentId", org.springframework.data.domain.Sort.Direction.ASC)
                .on("documentVersion", org.springframework.data.domain.Sort.Direction.DESC).unique().named("version_history"));
        mongo.indexOps("document_version_cleanup").ensureIndex(new org.springframework.data.mongodb.core.index.Index().on("state", org.springframework.data.domain.Sort.Direction.ASC)
                .on("nextAt", org.springframework.data.domain.Sort.Direction.ASC).on("claimUntil", org.springframework.data.domain.Sort.Direction.ASC).named("version_cleanup_dispatch"));
        mongo.indexOps("document_version_cleanup").ensureIndex(new org.springframework.data.mongodb.core.index.Index().on("kind", org.springframework.data.domain.Sort.Direction.ASC)
                .on("state", org.springframework.data.domain.Sort.Direction.ASC).on("vectorLeaseUntil", org.springframework.data.domain.Sort.Direction.ASC).named("version_cleanup_vector"));
    }
    @BeforeEach void setup() {
        tenant = UUID.randomUUID().toString().replace("-", "").substring(0, 24); id = UUID.randomUUID().toString();
        store = new Store(); operations = new DocumentOperationsService(mongo, tx, store, true, true, true);
        versions = new DocumentVersionService(mongo, operations, store, true, true, true, 10485760);
        queueConfirmed = true; publicationSends = 0; publicationHook = () -> {};
        // Only Redis is a test adapter. Registration, publication claims, transactions,
        // reservation and extraction commit below use the actual main implementations.
        var queue = org.mockito.Mockito.mock(com.linh.document.services.queue.impl.RedisIngestionQueueImpl.class, invocation -> {
            if (invocation.getMethod().getName().equals("enqueueDurably")) {
                publicationSends++; publicationHook.run(); return queueConfirmed;
            }
            return org.mockito.Answers.RETURNS_DEFAULTS.answer(invocation);
        });
        var publisher = new com.linh.document.services.queue.impl.IngestionIntentPublisher(
                new com.linh.document.repository.ExtractionAttemptsRepository(mongo),
                new com.linh.document.repository.IngestionPublicationClaims(mongo), queue);
        publication = new DocumentVersionPublication(mongo, operations, publisher, 60000);
        cleanup = new DocumentVersionCleanup(mongo, operations, store, true, true);
        source = tenant + "/" + course + "/" + id + "/1.pdf"; store.blobs.put(source, pdf);
        mongo.insert(new Document("_id", id).append("tenantId", tenant).append("courseId", course).append("accessScope", "COURSE")
                .append("uploaderUserId", actor).append("idempotencyKey", "initial").append("fileName", "one.pdf")
                .append("byteSize", pdf.length).append("checksumSha256", DocumentVersionService.hash(pdf)).append("storageKey", source)
                .append("status", "COMPLETED").append("documentVersion", 1).append("createdAt", new Date(1000))
                .append("artifactExcerpt", "private extracted content").append("activeGeneration", "old-generation"), "documents");
    }
    @AfterEach void clear() {
        for (String collection : List.of("documents", "document_versions", "document_version_operations", "document_version_cleanup", "ingestion_attempts", "ingestion_jobs", "ingestion_outbox", "document_operation_audit", "extraction_message_attempts", "extraction_publication_intents", "extracted_pages", "extraction_message_audit"))
            mongo.remove(Query.query(Criteria.where("tenantId").is(tenant)), collection);
    }
    @AfterAll static void close() throws Exception { if (factory != null) factory.destroy(); }
    Map<String, Object> replace(String key, int expected) { return versions.replace(tenant, course, id, actor, key, expected, "two.pdf", "%PDF-version-two".getBytes(), () -> {}); }
    Document root() { return versions.root(tenant, course, id); }
    void finish() { mongo.updateFirst(Query.query(Criteria.where("_id").is(id)), new Update().set("status", "COMPLETED"), "documents"); }
    void due() { mongo.updateMulti(Query.query(Criteria.where("tenantId").is(tenant)), new Update().set("nextAt", new Date(0)), DocumentVersionService.CLEANUP); }
    Document job() { return mongo.findOne(Query.query(Criteria.where("tenantId").is(tenant).and("kind").is("PURGE")), Document.class, DocumentVersionService.CLEANUP); }

    @Test void replacementKeepsIdentityAndSourceAndReplayDoesNotRollBack() {
        var receipt = replace("first", 1); assertEquals(2, receipt.get("acceptedVersion")); assertEquals("ACCEPTED", receipt.get("state"));
        assertEquals(id, root().getString("_id")); assertEquals("UPLOADED", root().getString("status"));
        assertFalse(root().containsKey("artifactExcerpt")); assertFalse(root().containsKey("activeGeneration")); assertTrue(store.exists(source));
        assertNull(receipt.get("attemptId"));
        assertEquals(0, mongo.count(Query.query(Criteria.where("tenantId").is(tenant)), "ingestion_attempts"));
        assertEquals(0, mongo.count(Query.query(Criteria.where("tenantId").is(tenant)), "ingestion_outbox"));
        var registration = mongo.findById(receipt.get("jobId"), Document.class, "extraction_message_attempts");
        assertEquals("D03_REGISTERED", registration.getString("registration")); assertEquals(0, registration.getInteger("attemptCount"));
        assertEquals("D03", mongo.findById(receipt.get("jobId"), Document.class, "ingestion_jobs").getString("ingestionAuthority"));
        assertEquals("PENDING", mongo.findById(receipt.get("jobId"), Document.class, "extraction_publication_intents").getString("state"));
        assertEquals(true, versions.detail(tenant, course, id, 1).get("restorable"));
        var publicData = versions.list(tenant, course, id, 1, 1);
        assertEquals(1, ((List<?>) publicData.get("items")).size()); assertEquals(2L, publicData.get("total"));
        assertFalse(publicData.toString().contains("storageKey")); assertFalse(publicData.toString().contains("private extracted"));
        finish(); replace("second", 2);
        assertEquals(false, replace("first", 1).get("isCurrent")); assertEquals(3, root().getInteger("documentVersion")); assertEquals(2, store.puts);
        assertThrows(DocumentException.class, () -> versions.replace(tenant, course, id, actor, "first", 1, "different.pdf", pdf, () -> {}));
        assertEquals(1, ((List<?>) versions.list(tenant, course, id, 3, 1).get("items")).size());
        assertEquals(0, ((List<?>) versions.list(tenant, course, id, 4, 1).get("items")).size());
    }
    @Test void restoreCopiesVerifiedSourceIntoNewVersionAndFencesOldWorker() {
        var second = replace("replace", 1);
        var lifecycle = new IngestionLifecycleService(mongo, tx, operations, store);
        String jobId = second.get("jobId").toString(), attempt = UUID.randomUUID().toString();
        assertThrows(DocumentException.class, () -> lifecycle.claim(jobId, null));
        publication.dispatch(); assertEquals("QUEUED", root().getString("status"));
        var reservations = new com.linh.document.services.extraction.impl.ExtractionReservationService(mongo, tx);
        var claimed = reservations.reserveWithSource(tenant, id, 2, jobId, "version-worker", attempt, 60000, 0, 5,
                "document:ingest", "version-fixture", "1-0").orElseThrow();
        var pages = new com.linh.document.repository.ExtractedPagesRepository(mongo);
        pages.initializeIndexes();
        var commits = new com.linh.document.services.extraction.impl.ExtractionCommitService(mongo, tx, pages);
        var extracted = List.of(new com.linh.document.services.extraction.ExtractedPage(1, "page one"),
                new com.linh.document.services.extraction.ExtractedPage(2, "page two"));
        long fence = ((Number) claimed.get("fencingToken")).longValue();
        assertTrue(reservations.prepareCommit(tenant, id, 2, jobId, "version-worker", attempt, fence));
        commits.commitSourceBound(tenant, id, 2, jobId, attempt, "version-worker", fence, extracted);
        assertEquals(2, root().getInteger("pageCount"));
        assertEquals("EXTRACTED", mongo.findById(jobId, Document.class, "extraction_message_attempts").getString("state"));
        // Embedding/vector completion is an external boundary; this fixture allows the next content revision.
        finish();
        var restored = versions.restore(tenant, course, id, actor, "restore", 2, 1, () -> {});
        assertEquals(3, restored.get("acceptedVersion")); assertEquals(1, root().getInteger("restoredFrom"));
        assertNotEquals(source, root().getString("storageKey")); assertArrayEquals(pdf, store.read(root().getString("storageKey"), 100));
        assertNotEquals(second.get("jobId"), restored.get("jobId")); assertNull(restored.get("attemptId"));
        assertThrows(DocumentException.class, () -> lifecycle.claim(jobId, attempt));
        assertThrows(IllegalStateException.class, () -> reservations.reserve(tenant, id, 2, jobId,
                "old-worker", UUID.randomUUID().toString(), 60000, 0, 5));
        assertThrows(IllegalStateException.class, () -> commits.commitSourceBound(tenant, id, 2, jobId,
                attempt, "version-worker", fence, extracted));
        assertEquals(3, root().getInteger("documentVersion"));
        versions.purge(tenant, course, id, 2, 3, actor); due(); cleanup.sweep();
        var vectorClaim = (Map<?, ?>) ((List<?>) cleanup.claimVectors().get("items")).get(0);
        cleanup.completeVectors(vectorClaim.get("jobId").toString(), vectorClaim.get("leaseToken").toString());
        assertNull(mongo.findById(jobId, Document.class, "extraction_message_attempts"));
        assertNull(mongo.findById(jobId, Document.class, "extraction_publication_intents"));
        assertEquals(0, mongo.count(Query.query(Criteria.where("tenantId").is(tenant).and("documentId").is(id).and("documentVersion").is(2)), "extracted_pages"));
        assertNotNull(mongo.findById(restored.get("jobId"), Document.class, "extraction_message_attempts"));
        assertTrue(store.exists(root().getString("storageKey")));
    }
    @Test void uncertainPublicationDoesNotQueueAllocateOrReplay() {
        var receipt = replace("uncertain", 1); queueConfirmed = false;
        publication.dispatch(); assertEquals(1, publicationSends); assertEquals("UPLOADED", root().getString("status"));
        assertEquals("RECONCILIATION_REQUIRED", mongo.findById(receipt.get("jobId"), Document.class, "extraction_publication_intents").getString("state"));
        mongo.updateFirst(Query.query(Criteria.where("_id").is(receipt.get("operationId"))), new Update().set("publicationNextAt", new Date(0)), DocumentVersionService.OPERATIONS);
        queueConfirmed = true; publication.dispatch();
        assertEquals(1, publicationSends); assertEquals("UPLOADED", root().getString("status"));
        assertEquals(0, mongo.findById(receipt.get("jobId"), Document.class, "extraction_message_attempts").getInteger("attemptCount"));
    }
    @Test void publicationOfOldVersionCannotQueueNewerRestoredRoot() {
        var old = replace("race-publication", 1);
        publicationHook = () -> { finish(); versions.restore(tenant, course, id, actor, "race-restore", 2, 1, () -> {}); };
        publication.dispatch();
        assertEquals(3, root().getInteger("documentVersion")); assertEquals("UPLOADED", root().getString("status"));
        assertEquals("SUPERSEDED", mongo.findById(old.get("operationId"), Document.class, DocumentVersionService.OPERATIONS).getString("publicationState"));
        assertEquals("UPLOADED", mongo.findById(com.linh.document.utils.IngestionJobIds.forVersion(id, 3), Document.class, "ingestion_jobs").getString("status"));
        publicationHook = () -> {}; publication.dispatch(); assertEquals("QUEUED", root().getString("status"));
    }
    @Test void failedAcceptanceTransactionRollsBackHistoryRootAndQueueTogether() {
        String jobId = com.linh.document.utils.IngestionJobIds.forVersion(id, 2);
        mongo.insert(new Document("_id", jobId).append("tenantId", tenant).append("documentId", id).append("documentVersion", 2), "ingestion_jobs");
        assertThrows(DocumentException.class, () -> replace("rollback", 1));
        assertEquals(1, root().getInteger("documentVersion")); assertEquals(0, mongo.count(Query.query(Criteria.where("tenantId").is(tenant)), "document_versions"));
        assertEquals(0, mongo.count(Query.query(Criteria.where("tenantId").is(tenant)), "ingestion_attempts"));
        assertEquals(0, mongo.count(Query.query(Criteria.where("tenantId").is(tenant)), "ingestion_outbox"));
        assertEquals(0, mongo.count(Query.query(Criteria.where("tenantId").is(tenant)), "extraction_message_attempts"));
        assertEquals(0, mongo.count(Query.query(Criteria.where("tenantId").is(tenant)), "extraction_publication_intents"));
        due(); cleanup.sweep(); assertEquals(1, store.blobs.size()); assertTrue(store.exists(source));
    }
    @Test void startupRequiresCompatibleIndexesAndDistinctCleanupCredential() {
        var config = new com.linh.document.configuration.DocumentVersionConfiguration(mongo, true, true, true, "x".repeat(32), "y".repeat(32), "z".repeat(32), "p".repeat(32));
        assertDoesNotThrow(config::verifyIndexes);
        assertThrows(IllegalArgumentException.class, () -> new com.linh.document.configuration.DocumentVersionConfiguration(mongo, true, true, true, "x".repeat(32), "x".repeat(32), "", ""));
        mongo.indexOps("document_versions").dropIndex("version_history");
        try { assertThrows(IllegalStateException.class, config::verifyIndexes); }
        finally { mongo.indexOps("document_versions").ensureIndex(new org.springframework.data.mongodb.core.index.Index().on("tenantId", org.springframework.data.domain.Sort.Direction.ASC)
                    .on("courseId", org.springframework.data.domain.Sort.Direction.ASC).on("documentId", org.springframework.data.domain.Sort.Direction.ASC)
                    .on("documentVersion", org.springframework.data.domain.Sort.Direction.DESC).unique().named("version_history")); }
    }
    @Test void expiredVectorLeaseCannotAcknowledgeAndLateOrphansAreReconciled() {
        assertThrows(IllegalStateException.class, () -> versions.replace(tenant, course, id, actor, "orphan", 1, "x.pdf", pdf, () -> { throw new IllegalStateException("revoked"); }));
        var orphan = mongo.findOne(Query.query(Criteria.where("tenantId").is(tenant)), Document.class, DocumentVersionService.CLEANUP);
        due(); cleanup.sweep(); store.blobs.put(orphan.getString("prefix") + "source.pdf", pdf);
        due(); cleanup.sweep(); assertEquals(1, store.blobs.size());
        replace("replace", 1); versions.purge(tenant, course, id, 1, 2, actor); due(); cleanup.sweep();
        var claim = (Map<?, ?>) ((List<?>) cleanup.claimVectors().get("items")).get(0);
        mongo.updateFirst(Query.query(Criteria.where("_id").is(claim.get("jobId"))), new Update().set("vectorLeaseUntil", new Date(0)), DocumentVersionService.CLEANUP);
        assertThrows(DocumentException.class, () -> cleanup.completeVectors(claim.get("jobId").toString(), claim.get("leaseToken").toString()));
        assertEquals("PURGING", versions.detail(tenant, course, id, 1).get("state"));
    }
    @Test void failuresAndRevocationNeverChangeRootAndCompensationIsDurable() {
        assertThrows(IllegalStateException.class, () -> versions.replace(tenant, course, id, actor, "revoked", 1, "two.pdf", pdf, () -> { throw new IllegalStateException("revoked"); }));
        assertEquals(1, root().getInteger("documentVersion")); assertTrue(store.exists(source)); assertEquals(2, store.blobs.size());
        due(); cleanup.sweep(); assertEquals(1, store.blobs.size()); assertTrue(store.exists(source));
        store.failPut = true; assertThrows(IllegalStateException.class, () -> replace("put-failure", 1)); assertEquals(1, root().getInteger("documentVersion"));
        assertThrows(DocumentException.class, () -> replace("revoked", 1));
    }
    @Test void concurrentReplacementHasOneWinnerAndCleansOnlyLosingSource() throws Exception {
        var gate = new CyclicBarrier(2); var pool = Executors.newFixedThreadPool(2);
        try {
            List<Future<Boolean>> futures = new ArrayList<>();
            for (String key : List.of("race-a", "race-b")) futures.add(pool.submit(() -> {
                try { versions.replace(tenant, course, id, actor, key, 1, "two.pdf", pdf, () -> { try { gate.await(10, TimeUnit.SECONDS); } catch (Exception e) { throw new IllegalStateException(e); } }); return true; }
                catch (DocumentException e) { return false; }
            }));
            int winners = 0; for (var future : futures) if (future.get(30, TimeUnit.SECONDS)) winners++;
            assertEquals(1, winners); assertEquals(2, root().getInteger("documentVersion"));
            String current = root().getString("storageKey"); due(); cleanup.sweep();
            assertTrue(store.exists(current)); assertTrue(store.exists(source)); assertEquals(2, store.blobs.size());
            assertEquals(1, mongo.count(Query.query(Criteria.where("tenantId").is(tenant)), "ingestion_jobs"));
        } finally { pool.shutdownNow(); }
    }
    private void vector(String tenantId, String courseId, String documentId, int version, String operation) {
        mongo.insert(new Document("tenantId", tenantId).append("courseId", courseId).append("documentId", documentId)
                .append("documentVersion", version).append("operationId", operation).append("chunkId", operation)
                .append("payload", new Document("text", "private " + operation).append("vector", List.of(0.0, 1.0))),
                "document_chunk_vectors");
    }

    @Test void purgeWorkerDeletesEveryGenerationAndPreservesOtherScopes() {
        replace("replace", 1);
        versions.purge(tenant, course, id, 1, 2, actor);
        vector(tenant, course, id, 1, "old-generation");
        vector(tenant, course, id, 1, "partial");
        vector(tenant, course, id, 2, "current");
        vector(tenant, "other", id, 1, "other-course");
        vector(tenant, course, id + "-other", 1, "other-doc");
        vector(tenant + "-other", course, id, 1, "other-tenant");
        var rows = mongo.getCollection("document_chunk_vectors");
        var all = new Document("tenantId", new Document("$in", List.of(tenant, tenant + "-other")));
        try {
            due();
            cleanup.sweep();
            new DocumentVersionCleanup(mongo, operations, store, true, false).sweepVectors();
            assertEquals(6, rows.countDocuments(all));
            cleanup.sweepVectors();
            cleanup.sweepVectors();
            assertEquals(4, rows.countDocuments(all));
            assertEquals(0, rows.countDocuments(new Document("tenantId", tenant).append("courseId", course)
                    .append("documentId", id).append("documentVersion", 1)));
            assertEquals("DONE", job().getString("state"));
            assertEquals("PURGED", versions.detail(tenant, course, id, 1).get("state"));
        } finally {
            rows.deleteMany(all);
        }
    }

    @Test void cannotAttestBeforeVectorRemovalOrDeleteUnderExpiredLease() {
        replace("replace", 1);
        versions.purge(tenant, course, id, 1, 2, actor);
        due(); cleanup.sweep();
        for (int i = 0; i < 130; i++) vector(tenant, course, id, 1, "partial-" + i);
        var rows = mongo.getCollection("document_chunk_vectors");
        var filter = new Document("tenantId", tenant);
        try {
            var claim = (Map<?, ?>) ((List<?>) cleanup.claimVectors().get("items")).get(0);
            String jobId = claim.get("jobId").toString(), lease = claim.get("leaseToken").toString();
            assertThrows(DocumentException.class, () -> cleanup.completeVectors(jobId, lease));
            assertEquals(128, cleanup.deleteVectorBatch(jobId, lease));
            assertThrows(DocumentException.class, () -> cleanup.completeVectors(jobId, lease));
            mongo.updateFirst(Query.query(Criteria.where("_id").is(jobId)),
                    new Update().set("vectorLeaseUntil", new Date(0)), DocumentVersionService.CLEANUP);
            assertThrows(DocumentException.class, () -> cleanup.deleteVectorBatch(jobId, lease));
            assertEquals(2, rows.countDocuments(filter));
            cleanup.sweepVectors();
            assertEquals(0, rows.countDocuments(filter));
            assertThrows(DocumentException.class, () -> cleanup.completeVectors(jobId, lease));
            assertEquals("DONE", job().getString("state"));
        } finally {
            rows.deleteMany(filter);
        }
    }

    @Test void purgeWaitsForSourceAndLeasedVectorAttestationAndRemovesOnlyOldMetadata() {
        replace("replace", 1);
        assertThrows(DocumentException.class, () -> versions.purge(tenant, course, id, 2, 2, actor));
        assertEquals("PURGING", versions.purge(tenant, course, id, 1, 2, actor).get("state"));
        assertThrows(DocumentException.class, () -> versions.restore(tenant, course, id, actor, "restore", 2, 1, () -> {}));
        store.failDelete = true; cleanup.sweep(); assertEquals("PENDING", job().getString("state"));
        assertEquals(List.of(), cleanup.claimVectors().get("items"));
        store.failDelete = false; due(); cleanup.sweep(); assertEquals("VECTOR_PENDING", job().getString("state"));
        assertFalse(store.exists(source)); assertTrue(store.exists(root().getString("storageKey")));
        var claim = (Map<?, ?>) ((List<?>) cleanup.claimVectors().get("items")).get(0);
        String jobId = claim.get("jobId").toString(), lease = claim.get("leaseToken").toString();
        assertThrows(DocumentException.class, () -> cleanup.completeVectors(jobId, UUID.randomUUID().toString()));
        assertEquals(true, cleanup.completeVectors(jobId, lease).get("completed"));
        assertEquals(true, cleanup.completeVectors(jobId, lease).get("completed"));
        assertEquals("PURGED", versions.detail(tenant, course, id, 1).get("state"));
        assertEquals(1, mongo.count(Query.query(Criteria.where("tenantId").is(tenant)), "ingestion_jobs"));
    }
    @Test void checksumScopeBusyAndRolloutGuardsFailClosed() {
        assertThrows(DocumentException.class, () -> versions.list("d".repeat(24), course, id, 1, 20));
        assertThrows(DocumentException.class, () -> versions.replace(tenant, course, id, actor, "bad", 1, "x.pdf", "not pdf".getBytes(), () -> {}));
        assertThrows(DocumentException.class, () -> replace("stale", 2)); assertEquals(0, store.puts);
        replace("replace", 1); assertThrows(DocumentException.class, () -> replace("busy", 2)); finish();
        store.blobs.put(source, "%PDF-tampered-source".getBytes());
        assertThrows(DocumentException.class, () -> versions.restore(tenant, course, id, actor, "restore", 2, 1, () -> {}));
        assertEquals(2, root().getInteger("documentVersion"));
        var disabled = new DocumentVersionService(mongo, operations, store, true, true, false, 10485760);
        assertThrows(DocumentException.class, () -> disabled.replace(tenant, course, id, actor, "disabled", 2, "x.pdf", pdf, () -> {}));
        assertEquals(1, store.puts);
    }
}
