package com.linh.document.services.business;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import com.linh.document.services.storage.StoragePolicyGateway;
import com.linh.document.services.storage.StorageQuotaService;
import org.springframework.data.mongodb.core.query.Update;
import java.util.Date;
import static org.springframework.data.mongodb.core.query.Criteria.where;
import static org.springframework.data.mongodb.core.query.Query.query;

import com.linh.document.exception.DocumentException;
import com.linh.document.services.storage.IDocumentObjectStore;
import com.linh.document.repository.DocumentsRepository;
import com.linh.document.repository.ExtractionMessageAuditRepository;
import com.linh.document.services.storage.impl.S3DocumentObjectStoreImpl;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import java.net.URI;
import java.util.List;
import java.util.UUID;
import org.bson.Document;
import org.bson.types.ObjectId;
import org.junit.jupiter.api.*;
import org.springframework.data.mongodb.MongoTransactionManager;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.SimpleMongoClientDatabaseFactory;
import org.springframework.transaction.support.TransactionTemplate;

class CourseDeletionMongoTest {
    static SimpleMongoClientDatabaseFactory factory;
    static MongoTemplate mongo;
    static TransactionTemplate tx;
    final String tenant = new ObjectId().toHexString(), course = new ObjectId().toHexString();
    final String owner = new ObjectId().toHexString(), actor = new ObjectId().toHexString();
    final String id = UUID.randomUUID().toString(), key = tenant + "/" + course + "/" + id + "/1.pdf";
    final IDocumentObjectStore objects = mock(IDocumentObjectStore.class);
    DocumentOperationsService operations;
    CourseDocumentDeletion service;

    @BeforeAll static void start() {
        String uri = System.getenv("DOCUMENT_TEST_MONGODB_URI");
        Assumptions.assumeTrue(uri != null);
        assertEquals("127.0.0.1", URI.create(uri).getHost());
        assertEquals("/document_sandbox", URI.create(uri).getPath());
        factory = new SimpleMongoClientDatabaseFactory(uri);
        mongo = new MongoTemplate(factory);
        tx = new TransactionTemplate(new MongoTransactionManager(factory));
        new com.linh.document.repository.DocumentsRepository(mongo, tx).initializeIndexes();
    }

    @BeforeEach void seed() {
        operations = new DocumentOperationsService(mongo, tx, objects, true, true, true);
        service = new CourseDocumentDeletion(mongo, operations);
        mongo.insert(new Document("_id", id).append("tenantId", tenant).append("courseId", course)
                .append("accessScope", "COURSE").append("uploaderUserId", owner).append("idempotencyKey", id)
                .append("status", "COMPLETED").append("indexStatus", "READY").append("activeGeneration", "g")
                .append("activeVectorIndex", new Document("indexVersion", "v1")).append("storageKey", key)
                .append("documentVersion", 1).append("artifactExcerpt", "private"), "documents");
    }

    @AfterEach void clear() {
        for (var name : List.of("documents", CourseDocumentDeletion.JOBS, "document_operation_audit",
                "extraction_message_attempts", "ingestion_jobs", "extraction_publication_intents", "storage_accounts", "storage_entries",
                "document_versions", "extraction_message_audit", "document_version_operations", "document_chunk_vectors", "extracted_pages"))
            mongo.remove(query(where("tenantId").is(tenant)), name);
    }

    @AfterEach void clearEvent() {
        mongo.remove(query(where("event.resourceId").is(id)), "notification_outbox");
    }

    CourseDeletionCleanup worker(boolean events) {
        return new CourseDeletionCleanup(mongo, operations, objects,
                new StorageQuotaService(mongo, tx, mock(StoragePolicyGateway.class), true), events);
    }

    void charge(String state) {
        mongo.insert(new Document("_id", "tenant:" + tenant).append("tenantId", tenant).append("initialized", true)
                .append("usedBytes", state.equals("reserved") ? 11L : 18L)
                .append("reservedBytes", state.equals("reserved") ? 7L : 0L)
                .append("allocatedBytes", 18L).append("fileCount", 2L), "storage_accounts");
        mongo.insert(new Document("_id", "course:" + id).append("tenantId", tenant).append("documentId", id)
                .append("scope", "course").append("state", state).append("bytes", 7L), "storage_entries");
    }

    void retry() {
        mongo.updateFirst(query(where("tenantId").is(tenant)), new Update().set("nextAt", new Date(0))
                .set("claimUntil", new Date(0)), CourseDocumentDeletion.JOBS);
    }

    Document account() { return mongo.findById("tenant:" + tenant, Document.class, "storage_accounts"); }

    Document scoped() {
        return new Document("tenantId", tenant).append("courseId", course).append("documentId", id);
    }

    @Test void confirmsBothSourcesBeforeRefundAndEmitsOnceForUploader() {
        charge("committed");
        String managed = "course-versions/v1/" + tenant + "/" + course + "/" + id + "/vop-" + "a".repeat(64) + "/source.pdf";
        mongo.updateFirst(query(where("_id").is(id)), new Update().set("documentVersion", 2)
                .set("storageKey", managed), "documents");
        mongo.insert(scoped().append("documentVersion", 1).append("state", "RETAINED").append("storageKey", key), "document_versions");
        mongo.insert(scoped().append("pageNumber", 1).append("documentVersion", 1), "extracted_pages");
        for (int i = 0; i < 131; i++)
            mongo.insert(scoped().append("documentVersion", i % 2 + 1).append("chunkIndex", i), "document_chunk_vectors");
        mongo.insert(scoped().append("courseId", actor), "document_chunk_vectors");
        var deletion = service.accept(tenant, course, id, actor);
        when(objects.removeCourseSources(tenant, course, id)).thenReturn(false, true);
        var cleanup = worker(true);
        cleanup.sweep();
        assertEquals("DELETING", current().get("status"));
        assertEquals(18L, account().get("allocatedBytes"));
        var event = query(where("event.resourceId").is(id));
        assertFalse(mongo.exists(event, "notification_outbox"));
        retry();
        cleanup.sweep();
        cleanup.sweep();
        assertEquals("DELETED", current().get("status"));
        assertEquals("DONE", service.accept(tenant, course, id, actor).get("cleanupStatus"));
        assertEquals(deletion.get("deletionId"), service.progress(tenant, course, id).get("deletionId"));
        assertEquals(11L, account().get("allocatedBytes"));
        assertEquals(11L, account().get("usedBytes"));
        assertEquals(1L, account().get("fileCount"));
        assertEquals("released", mongo.findById("course:" + id, Document.class, "storage_entries").get("state"));
        assertEquals(1, mongo.count(event, "notification_outbox"));
        var payload = mongo.findOne(event, Document.class, "notification_outbox").get("event", Document.class);
        assertEquals("document.deleted", payload.get("kind"));
        assertEquals(owner, payload.get("recipientUserId"));
        var rows = query(where("documentId").is(id));
        assertEquals(1, mongo.count(rows, "document_chunk_vectors"));
        assertEquals(actor, mongo.findOne(rows, Document.class, "document_chunk_vectors").get("courseId"));
        assertFalse(mongo.exists(rows, "document_versions"));
        assertFalse(mongo.exists(rows, "extracted_pages"));
        verify(objects, times(2)).removeCourseSources(tenant, course, id);
    }

    @Test void activeUploadAndLostClaimPreventFinalization() {
        charge("reserved");
        mongo.insert(scoped().append("state", "UPLOADING").append("leaseUntil", new Date(System.currentTimeMillis() + 60000)),
                "document_version_operations");
        service.accept(tenant, course, id, actor);
        var cleanup = worker(false);
        cleanup.sweep();
        verifyNoInteractions(objects);
        mongo.updateFirst(query(where("documentId").is(id)), new Update().set("leaseUntil", new Date(0)), "document_version_operations");
        retry();
        when(objects.removeCourseSources(tenant, course, id)).thenAnswer(call -> {
            mongo.updateFirst(query(where("tenantId").is(tenant)), new Update().set("claimOwner", "another"), CourseDocumentDeletion.JOBS);
            return true;
        }).thenReturn(true);
        cleanup.sweep();
        assertEquals(7L, account().get("reservedBytes"));
        assertEquals("DELETING", current().get("status"));
        assertTrue(mongo.exists(query(where("documentId").is(id)), "document_version_operations"));
        retry();
        cleanup.sweep();
        assertEquals(0L, account().get("reservedBytes"));
        assertEquals(11L, account().get("allocatedBytes"));
        assertEquals("DELETED", current().get("status"));
        assertFalse(mongo.exists(query(where("event.resourceId").is(id)), "notification_outbox"));
    }

    @Test void invalidSourceAndInconsistentLedgerFailClosed() {
        charge("committed");
        mongo.insert(scoped().append("state", "RETAINED").append("storageKey", "other/source.pdf"), "document_versions");
        service.accept(tenant, course, id, actor);
        var cleanup = worker(true);
        cleanup.sweep();
        verifyNoInteractions(objects);
        mongo.remove(query(where("documentId").is(id)), "document_versions");
        mongo.updateFirst(query(where("documentId").is(id)), new Update().set("bytes", 100L), "storage_entries");
        when(objects.removeCourseSources(tenant, course, id)).thenReturn(true);
        retry();
        cleanup.sweep();
        assertEquals(18L, account().get("usedBytes"));
        assertEquals("PENDING", service.progress(tenant, course, id).get("cleanupStatus"));
        assertEquals("DELETING", current().get("status"));
        assertFalse(mongo.exists(query(where("event.resourceId").is(id)), "notification_outbox"));
    }

    @AfterAll static void close() throws Exception { if (factory != null) factory.destroy(); }

    Document current() { return mongo.findById(id, Document.class, "documents"); }

    @Test void acceptsOnceAndFencesPendingWork() {
        var row = new Document("documentId", id).append("tenantId", tenant).append("documentVersion", 1);
        mongo.insert(new Document(row).append("state", "EXTRACTED").append("fencingToken", 3L)
                .append("publishClaim", "claim"), "extraction_message_attempts");
        mongo.insert(new Document(row).append("state", "CLAIMED").append("claimToken", "token"),
                "extraction_publication_intents");
        mongo.insert(new Document(row).append("status", "PROCESSING"), "ingestion_jobs");
        var result = service.accept(tenant, course, id, actor);
        assertEquals(result, service.accept(tenant, course, id, actor));
        assertEquals(result, service.progress(tenant, course, id));
        assertEquals("DELETING", result.get("status"));
        assertFalse(result.toString().contains(key));
        var doc = current();
        assertEquals("DELETING", doc.getString("status"));
        assertNotNull(doc.get("deletedAt"));
        assertNull(doc.get("activeVectorIndex"));
        assertNull(doc.get("artifactExcerpt"));
        assertThrows(DocumentException.class, () -> operations.document(tenant, course, id));
        assertEquals(1, mongo.count(query(where("tenantId").is(tenant)), "document_operation_audit"));
        var filter = query(where("documentId").is(id));
        var attempt = mongo.findOne(filter, Document.class, "extraction_message_attempts");
        assertEquals(4L, attempt.getLong("fencingToken"));
        assertNull(attempt.get("publishClaim"));
        assertEquals("CANCELLED", mongo.findOne(filter, Document.class, "ingestion_jobs").get("status"));
        assertEquals("CANCELLED", mongo.findOne(filter, Document.class, "extraction_publication_intents").get("state"));
    }

    @Test void delayedPublicationCannotRecreateJobOrLoseSkipAudit() {
        mongo.updateFirst(query(where("_id").is(id)), new Update().set("status", "UPLOADED").set("byteSize", 7L), "documents");
        var repository = new DocumentsRepository(mongo, tx);
        var uploaded = repository.findByDocumentIdAndTenantId(id, tenant).orElseThrow();
        service.accept(tenant, course, id, actor);
        var audit = new ExtractionMessageAuditRepository(mongo);
        var source = new Document("stream", "stream").append("group", "group").append("messageId", id);
        mongo.insert(scoped().append("_id", source).append("documentVersion", 1).append("jobId", id)
                .append("decision", "OBSERVED"), "extraction_message_audit");
        assertFalse(audit.decideVerifiedLifecycleSkip("stream", "group", id, tenant, id, 1, id));
        when(objects.removeCourseSources(tenant, course, id)).thenReturn(true);
        worker(false).sweep();
        assertEquals("DELETED", repository.markQueued(uploaded).status());
        assertFalse(mongo.exists(query(where("documentId").is(id)), "ingestion_jobs"));
        assertTrue(audit.decideVerifiedLifecycleSkip("stream", "group", id, tenant, id, 1, id));
    }

    @Test void minioRemovesOnlyThisDocumentAndReconcilesDelayedWrites() {
        String endpoint = System.getenv("D03_S3_TEST_ENDPOINT");
        String access = System.getenv("D03_S3_TEST_ACCESS"), secret = System.getenv("D03_S3_TEST_SECRET");
        Assumptions.assumeTrue(endpoint != null && access != null && secret != null);
        assertEquals("127.0.0.1", URI.create(endpoint).getHost());
        try (var client = S3Client.builder().endpointOverride(URI.create(endpoint))
                .region(Region.US_EAST_1).forcePathStyle(true)
                .credentialsProvider(StaticCredentialsProvider.create(AwsBasicCredentials.create(access, secret))).build()) {
            String bucket = "test-" + id;
            client.createBucket(request -> request.bucket(bucket));
            var store = new S3DocumentObjectStoreImpl(client, bucket);
            String version = "course-versions/v1/" + tenant + "/" + course + "/" + id + "/vop-" + "f".repeat(64) + "/source.pdf";
            String sibling = key.replace(id, id + "2");
            String manifest = key + ".processing/attempt/manifest.json";
            for (var path : List.of(key, manifest, version, sibling)) store.put(path, new byte[]{1});
            charge("committed");
            var cleanup = new CourseDeletionCleanup(mongo, operations, store,
                    new StorageQuotaService(mongo, tx, mock(StoragePolicyGateway.class), true), true);
            service.accept(tenant, course, id, actor);
            cleanup.sweep();
            assertEquals(18L, account().get("allocatedBytes"));
            retry();
            cleanup.sweep();
            assertEquals("DELETED", current().get("status"));
            for (var path : List.of(key, manifest, version)) assertFalse(store.exists(path));
            store.put(version, new byte[]{2});
            mongo.updateFirst(query(where("tenantId").is(tenant)), new Update().set("recheckAt", new Date(0)), CourseDocumentDeletion.JOBS);
            cleanup.reconcile();
            assertFalse(store.exists(version));
            assertTrue(store.exists(sibling));
            assertEquals(11L, account().get("allocatedBytes"));
            assertEquals(1, mongo.count(query(where("event.resourceId").is(id)), "notification_outbox"));
        }
    }

    @Test void rejectsOtherScopesAndDoesNotLeakProgress() {
        assertThrows(DocumentException.class, () -> service.progress(tenant, course, id));
        assertThrows(DocumentException.class, () -> service.accept(owner, course, id, actor));
        assertThrows(DocumentException.class, () -> service.accept(tenant, owner, id, actor));
        assertEquals("COMPLETED", current().getString("status"));
        service.accept(tenant, course, id, actor);
        assertThrows(DocumentException.class, () -> service.progress(tenant, owner, id));
    }
}
