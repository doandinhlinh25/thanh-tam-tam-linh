package com.linh.document.services.business;

import static org.junit.jupiter.api.Assertions.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.linh.document.exception.DocumentException;
import com.linh.document.services.authorization.PersonalDocumentAuthorizationGateway.Actor;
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

/** Native replica-set transactions; storage and Redis are explicitly fixture boundaries. */
class PersonalDocumentMongoTest {
    static SimpleMongoClientDatabaseFactory factory;
    static MongoTemplate mongo;
    static TransactionTemplate transactions;
    Actor owner, stranger;
    Store store;
    PersonalDocumentService library;
    PersonalDocumentLifecycle lifecycle;
    byte[] pdf;
    static class Store implements IDocumentObjectStore {
        final Map<String, byte[]> data = new ConcurrentHashMap<>();
        boolean failPut, failDelete;
        CountDownLatch entered, release;
        public void put(String key, byte[] bytes) {
            if (failPut) throw new IllegalStateException("private storage fixture failure");
            if (entered != null) {
                entered.countDown();
                try { if (!release.await(5, TimeUnit.SECONDS)) throw new IllegalStateException("test release timed out"); }
                catch (InterruptedException e) { Thread.currentThread().interrupt(); throw new IllegalStateException(e); }
            }
            data.put(key, bytes.clone());
        }
        /** {@inheritDoc} */
        public byte[] get(String key, long expectedBytes, long maxBytes) {
            byte[] bytes = data.get(key);
            if (bytes == null || expectedBytes != bytes.length || expectedBytes > maxBytes) {
                throw new IllegalStateException("Stored fixture size mismatch");
            }
            return bytes.clone();
        }
        public void remove(String key) { data.remove(key); }
        public boolean exists(String key) { return data.containsKey(key); }
        public byte[] read(String key, int max) { return data.get(key).clone(); }
        public boolean removePrefix(String prefix) {
            if (failDelete) throw new IllegalStateException("delete unavailable");
            data.keySet().removeIf(k -> k.startsWith(prefix)); return true;
        }
    }
    @BeforeAll static void connect() {
        String uri = System.getenv("DOCUMENT_TEST_MONGODB_URI");
        Assumptions.assumeTrue(uri != null, "NOT RUN: native Mongo fixture required");
        var parsed = URI.create(uri);
        assertTrue(Set.of("localhost", "127.0.0.1").contains(parsed.getHost())); assertEquals("/document_sandbox", parsed.getPath());
        factory = new SimpleMongoClientDatabaseFactory(uri); mongo = new MongoTemplate(factory);
        transactions = new TransactionTemplate(new MongoTransactionManager(factory));
        mongo.indexOps(PersonalDocumentService.FILES).ensureIndex(new Index().on("tenantId", Sort.Direction.ASC).on("ownerUserId", Sort.Direction.ASC)
                .on("idempotencyKey", Sort.Direction.ASC).unique().named("personal_upload_key"));
    }
    @BeforeEach void setup() throws Exception {
        owner = new Actor(UUID.randomUUID().toString().replace("-", "").substring(0, 24), "b".repeat(24));
        stranger = new Actor(owner.tenantId(), "a".repeat(24)); store = new Store();
        library = new PersonalDocumentService(mongo, transactions, store, true, true, 10485760);
        lifecycle = new PersonalDocumentLifecycle(library, mongo, store, org.mockito.Mockito.mock(org.springframework.data.redis.core.StringRedisTemplate.class), new ObjectMapper());
        try (var stream = getClass().getResourceAsStream("/upload-r1.pdf")) { pdf = stream.readAllBytes(); }
        library.readiness();
    }
    @AfterEach void cleanup() {
        for (String collection : List.of(PersonalDocumentService.FILES, PersonalDocumentService.OUTBOX, PersonalDocumentService.CLEANUP))
            mongo.remove(Query.query(Criteria.where("tenantId").is(owner.tenantId())), collection);
        mongo.remove(Query.query(Criteria.where("event.tenantId").is(owner.tenantId())), "notification_outbox");
    }
    @AfterAll static void close() throws Exception { if (factory != null) factory.destroy(); }
    String upload(String key) { return (String) library.upload(owner, key, "private.pdf", null, pdf).get("id"); }
    @Test void privateFailureNotificationContainsOnlyOwnerSafeReference() {
        org.springframework.test.util.ReflectionTestUtils.setField(lifecycle, "notificationsEnabled", true);
        String id = upload("private-notification"), attempt = library.find(owner, id, false).getString("attemptId");
        var lease = lifecycle.claim(owner, id, attempt);
        lifecycle.event(owner, id, attempt, (String) lease.get("leaseToken"), "FAILED", null, null, null, "INGESTION_FAILED", false, null);
        var event = mongo.findById("document:" + attempt, Document.class, "notification_outbox").get("event", Document.class);
        assertEquals("document.failed", event.getString("kind")); assertEquals(owner.userId(), event.getString("recipientUserId"));
        assertNull(event.get("courseId")); assertEquals(id, event.getString("resourceId")); assertFalse(event.containsKey("storageKey"));
    }
    @Test void privateExpiredLeaseCreatesExactlyOneFailureAlert() {
        org.springframework.test.util.ReflectionTestUtils.setField(lifecycle, "notificationsEnabled", true);
        String id = upload("private-expiry-alert"), attempt = library.find(owner, id, false).getString("attemptId");
        lifecycle.claim(owner, id, attempt);
        mongo.updateFirst(Query.query(Criteria.where("_id").is(id)), new Update().set("leaseUntil", new Date(0)), PersonalDocumentService.FILES);
        lifecycle.tick(); lifecycle.tick();
        assertEquals("FAILED", library.find(owner, id, false).getString("status"));
        assertEquals(1, mongo.count(Query.query(Criteria.where("event.tenantId").is(owner.tenantId())), "notification_outbox"));
        assertEquals("document.failed", mongo.findById("document:" + attempt, Document.class, "notification_outbox").get("event", Document.class).getString("kind"));
    }
    @Test void filesAreOwnerPrivateAndNeverAppearInCourseCollections() {
        String id = upload("owner-private");
        assertArrayEquals(pdf, library.content(owner, id));
        assertEquals(1L, library.list(owner, "PRIVATE", null, null, 1, 10).get("total"));
        assertEquals(0L, library.list(stranger, "", null, null, 1, 10).get("total"));
        assertThrows(DocumentException.class, () -> library.find(stranger, id, false));
        assertThrows(DocumentException.class, () -> library.content(stranger, id));
        assertThrows(DocumentException.class, () -> library.delete(stranger, id));
        assertThrows(DocumentException.class, () -> library.find(new Actor("f".repeat(24), owner.userId()), id, false));
        var publicView = PersonalDocumentService.metadata(library.find(owner, id, false));
        assertEquals("PERSONAL", publicView.get("accessScope"));
        assertFalse(publicView.containsKey("storageKey")); assertFalse(publicView.containsKey("ownerUserId"));
        assertEquals(0, mongo.count(Query.query(Criteria.where("tenantId").is(owner.tenantId())), "documents"));
        assertEquals(0, mongo.count(Query.query(Criteria.where("tenantId").is(owner.tenantId())), "ingestion_jobs"));
    }
    @Test void storageFailureIsRecoverableWithSameKeyWithoutFalseProcessing() {
        store.failPut = true;
        assertThrows(DocumentException.class, () -> upload("recover"));
        assertEquals(1L, library.list(owner, "", null, "failed", 1, 20).get("total"));
        store.failPut = false; String id = upload("recover");
        assertEquals(id, upload("recover"));
        var unavailableWorker = new PersonalDocumentService(mongo, transactions, store, true, false, 10485760);
        var progress = unavailableWorker.processing(owner, id);
        assertNull(progress.get("progress")); assertEquals("WORKER_NOT_READY", progress.get("reasonCode"));
        assertEquals(0, progress.get("pollAfterSeconds"));
        assertEquals(1, mongo.count(Query.query(Criteria.where("tenantId").is(owner.tenantId())), PersonalDocumentService.OUTBOX));
    }
    @Test void concurrentUploadUsesOneReservationAndDetectsConflictingContent() throws Exception {
        store.entered = new CountDownLatch(1); store.release = new CountDownLatch(1);
        try (var executor = Executors.newSingleThreadExecutor()) {
            var first = executor.submit(() -> upload("concurrent"));
            assertTrue(store.entered.await(5, TimeUnit.SECONDS));
            try { assertEquals("UPLOAD_IN_PROGRESS", assertThrows(DocumentException.class, () -> upload("concurrent")).code()); }
            finally { store.release.countDown(); }
            String id = first.get(10, TimeUnit.SECONDS);
            assertEquals(id, upload("concurrent"));
            assertEquals(1, store.data.size());
            assertEquals("IDEMPOTENCY_CONFLICT", assertThrows(DocumentException.class,
                    () -> library.upload(owner, "concurrent", "other.pdf", null, "%PDF-other".getBytes())).code());
        }
    }
    @Test void deletionIsImmediateForReadsDurableForCleanupAndCannotResurrect() {
        String id = upload("delete"); store.failDelete = true;
        assertEquals(true, library.delete(owner, id).get("cleanupPending"));
        assertThrows(DocumentException.class, () -> library.content(owner, id));
        assertThrows(DocumentException.class, () -> library.processing(owner, id));
        assertEquals(0L, library.list(owner, "", null, null, 1, 20).get("total"));
        lifecycle.cleanup(); assertEquals("DELETING", library.deletion(owner, id).get("status"));
        store.failDelete = false;
        mongo.updateFirst(Query.query(Criteria.where("_id").is(id)), new Update().set("nextAt", new Date(0)), PersonalDocumentService.CLEANUP);
        lifecycle.cleanup();
        assertEquals("DELETED", library.deletion(owner, id).get("status")); assertTrue(store.data.isEmpty());
        assertEquals("IDEMPOTENCY_KEY_RETIRED", assertThrows(DocumentException.class, () -> upload("delete")).code());
        assertEquals(false, library.delete(owner, id).get("cleanupPending"));
        assertThrows(DocumentException.class, () -> library.deletion(stranger, id));
    }
    @Test void workerRequiresCurrentLeaseAndActualManifestAndCannotRegressStage() {
        String id = upload("worker"); var row = library.find(owner, id, false); String attempt = row.getString("attemptId");
        var work = lifecycle.claim(owner, id, attempt); String token = (String) work.get("leaseToken");
        lifecycle.event(owner, id, attempt, token, "HEARTBEAT", "embedding", null, null, null, false, null);
        assertEquals("embedding", library.processing(owner, id).get("stage"));
        assertThrows(DocumentException.class, () -> lifecycle.event(owner, id, attempt, token, "HEARTBEAT", "extracting", null, null, null, false, null));
        assertThrows(DocumentException.class, () -> lifecycle.event(owner, id, attempt, token, "COMPLETED", null, 2, 3, null, true, attempt));
        store.put((String) work.get("artifactManifestKey"), "{}".getBytes());
        lifecycle.event(owner, id, attempt, token, "COMPLETED", null, 2, 3, null, true, attempt);
        assertEquals(2, PersonalDocumentService.metadata(library.find(owner, id, false)).get("pageCount"));
        assertEquals(3, PersonalDocumentService.metadata(library.find(owner, id, false)).get("chunkCount"));
        assertEquals(0, library.processing(owner, id).get("pollAfterSeconds"));
        assertEquals(true, lifecycle.event(owner, id, attempt, token, "COMPLETED", null, 2, 3, null, true, attempt).get("accepted"));
    }
    @Test void deleteWaitsForOldLeaseAndRejectsLateCompletion() {
        String id = upload("delete-active"); String attempt = library.find(owner, id, false).getString("attemptId");
        var work = lifecycle.claim(owner, id, attempt); String token = (String) work.get("leaseToken");
        library.delete(owner, id); lifecycle.cleanup();
        assertFalse(store.data.isEmpty()); assertEquals("DELETING", library.deletion(owner, id).get("status"));
        assertThrows(DocumentException.class, () -> lifecycle.event(owner, id, attempt, token, "HEARTBEAT", null, null, null, null, false, null));
        var cleanup = mongo.findById(id, Document.class, PersonalDocumentService.CLEANUP);
        assertTrue(cleanup.getDate("nextAt").after(new Date()));
    }
    @Test void storageQuotaIsRetainedUntilS3CleanupActuallyCompletes() {
        var policy = org.mockito.Mockito.mock(com.linh.document.services.storage.StoragePolicyGateway.class);
        org.mockito.Mockito.when(policy.limit(owner.tenantId())).thenReturn(1048576L);
        var quota = new com.linh.document.services.storage.StorageQuotaService(mongo, transactions, policy, true);
        library.setStorageQuota(quota);
        mongo.insert(new Document("_id", "tenant:" + owner.tenantId()).append("initialized", true).append("usedBytes", 0L).append("reservedBytes", 0L)
                .append("allocatedBytes", 0L).append("fileCount", 0L), com.linh.document.services.storage.StorageQuotaService.ACCOUNTS);
        try {
            String id = upload("quota-delete");
            upload("quota-delete"); // a retry must not consume storage twice
            assertEquals((long) pdf.length, quota.summary(owner.tenantId()).get("usedBytes"));
            library.delete(owner, id); store.failDelete = true; lifecycle.cleanup();
            assertEquals((long) pdf.length, quota.summary(owner.tenantId()).get("allocatedBytes"));
            store.failDelete = false;
            mongo.updateFirst(Query.query(Criteria.where("_id").is(id)), new Update().set("nextAt", new Date(0)), PersonalDocumentService.CLEANUP);
            lifecycle.cleanup(); lifecycle.cleanup();
            assertEquals(0L, quota.summary(owner.tenantId()).get("allocatedBytes"));
            assertEquals("DELETED", library.deletion(owner, id).get("status"));
        } finally {
            mongo.remove(Query.query(Criteria.where("_id").is("tenant:" + owner.tenantId())), com.linh.document.services.storage.StorageQuotaService.ACCOUNTS);
            mongo.remove(Query.query(Criteria.where("tenantId").is(owner.tenantId())), com.linh.document.services.storage.StorageQuotaService.ENTRIES);
        }
    }
    @Test void lateUploadAfterDeletionReopensDurableCleanupWithoutResurrectingReads() throws Exception {
        store.entered = new CountDownLatch(1); store.release = new CountDownLatch(1);
        try (var executor = Executors.newSingleThreadExecutor()) {
            var upload = executor.submit(() -> upload("late-upload"));
            assertTrue(store.entered.await(5, TimeUnit.SECONDS));
            var reserved = mongo.findOne(Query.query(Criteria.where("tenantId").is(owner.tenantId())), Document.class, PersonalDocumentService.FILES);
            String id = reserved.getString("_id"); library.delete(owner, id);
            // Advance only the isolated cleanup fixture to model an overdue storage response.
            mongo.updateFirst(Query.query(Criteria.where("_id").is(id)), new Update().set("nextAt", new Date(0)), PersonalDocumentService.CLEANUP);
            lifecycle.cleanup(); assertEquals("DELETED", library.deletion(owner, id).get("status"));
            store.release.countDown(); assertThrows(ExecutionException.class, () -> upload.get(10, TimeUnit.SECONDS));
            assertEquals("DELETING", library.deletion(owner, id).get("status"));
            assertThrows(DocumentException.class, () -> library.content(owner, id));
            lifecycle.cleanup(); assertTrue(store.data.isEmpty()); assertEquals("DELETED", library.deletion(owner, id).get("status"));
        } finally { store.release.countDown(); }
    }
    private byte[] docx(String wordXml, String extra) throws Exception {
        var output = new java.io.ByteArrayOutputStream();
        try (var zip = new java.util.zip.ZipOutputStream(output)) {
            for (var entry : Map.of("[Content_Types].xml", "<Types xmlns='http://schemas.openxmlformats.org/package/2006/content-types'/>",
                    "_rels/.rels", "<Relationships xmlns='http://schemas.openxmlformats.org/package/2006/relationships'/>", "word/document.xml", wordXml).entrySet()) {
                zip.putNextEntry(new java.util.zip.ZipEntry(entry.getKey())); zip.write(entry.getValue().getBytes(java.nio.charset.StandardCharsets.UTF_8)); zip.closeEntry();
            }
            if (extra != null) { zip.putNextEntry(new java.util.zip.ZipEntry(extra)); zip.write(new byte[]{1}); zip.closeEntry(); }
        }
        return output.toByteArray();
    }
    @Test void privateDocxIsStoredWithoutEnteringPdfCoursePipelineAndRejectsUnsafePackages() throws Exception {
        byte[] bytes = docx("<w:document xmlns:w='http://schemas.openxmlformats.org/wordprocessingml/2006/main'><w:body/></w:document>", null);
        var result = library.upload(owner, "docx", "lecture.docx", null, bytes);
        assertEquals("DOCX", result.get("format")); assertEquals(PersonalDocumentFormat.DOCX.mediaType, result.get("contentType"));
        assertArrayEquals(bytes, library.content(owner, (String) result.get("id")));
        String id = (String) result.get("id"), attempt = library.find(owner, id, false).getString("attemptId");
        var work = lifecycle.claim(owner, id, attempt);
        assertEquals("DOCX", work.get("format")); store.put((String) work.get("artifactManifestKey"), "{}".getBytes());
        lifecycle.event(owner, id, attempt, (String) work.get("leaseToken"), "COMPLETED", null, null, 1, null, true, attempt);
        assertNull(PersonalDocumentService.metadata(library.find(owner, id, false)).get("pageCount"));
        assertThrows(DocumentException.class, () -> PersonalDocumentFormat.detect("macro.docx", docx("<document/>", "word/vbaProject.bin")));
        assertThrows(DocumentException.class, () -> PersonalDocumentFormat.detect("external.docx", docx("<!DOCTYPE document [<!ENTITY x SYSTEM 'file:///must-not-read'>]><document>&x;</document>", null)));
        assertThrows(DocumentException.class, () -> PersonalDocumentFormat.detect("bad.docx", pdf));
        assertThrows(DocumentException.class, () -> PersonalDocumentFormat.detect("bad.docx", docx("<document/>", "../traversal")));
        assertThrows(DocumentException.class, () -> PersonalDocumentFormat.detect("expanded.docx", docx("<document>" + " ".repeat(21 * 1024 * 1024) + "</document>", null)));
    }
    @Test void dispatchReportsFailureThenPublishesOnlyToPrivateStreamWithoutBrowserSecrets() throws Exception {
        String id = upload("dispatch");
        var redis = org.mockito.Mockito.mock(org.springframework.data.redis.core.StringRedisTemplate.class);
        org.mockito.Mockito.doThrow(new IllegalStateException("queue down")).when(redis).execute(
                org.mockito.ArgumentMatchers.any(org.springframework.data.redis.core.script.RedisScript.class), org.mockito.ArgumentMatchers.anyList(), org.mockito.ArgumentMatchers.anyString());
        var dispatcher = new PersonalDocumentLifecycle(library, mongo, store, redis, new ObjectMapper());
        dispatcher.dispatch();
        assertEquals("UPLOADED", library.find(owner, id, false).getString("status"));
        assertEquals(1, mongo.findById(id, Document.class, PersonalDocumentService.OUTBOX).getInteger("failures"));
        org.mockito.Mockito.clearInvocations(redis);
        org.mockito.Mockito.doReturn(1L).when(redis).execute(org.mockito.ArgumentMatchers.any(org.springframework.data.redis.core.script.RedisScript.class),
                org.mockito.ArgumentMatchers.anyList(), org.mockito.ArgumentMatchers.anyString());
        mongo.updateFirst(Query.query(Criteria.where("_id").is(id)), new Update().set("nextAt", new Date(0)), PersonalDocumentService.OUTBOX);
        dispatcher.dispatch();
        assertEquals("QUEUED", library.find(owner, id, false).getString("status"));
        var keys = org.mockito.ArgumentCaptor.forClass(List.class); var payload = org.mockito.ArgumentCaptor.forClass(String.class);
        org.mockito.Mockito.verify(redis).execute(org.mockito.ArgumentMatchers.any(org.springframework.data.redis.core.script.RedisScript.class), keys.capture(), payload.capture());
        assertEquals("personal-document-ingestion", keys.getValue().get(1));
        var event = new ObjectMapper().readTree(payload.getValue());
        assertEquals("PERSONAL", event.path("accessScope").asText()); assertEquals(owner.userId(), event.path("ownerUserId").asText());
        assertFalse(payload.getValue().contains("tokenAdmin")); assertFalse(payload.getValue().contains("storageKey"));
    }
}
