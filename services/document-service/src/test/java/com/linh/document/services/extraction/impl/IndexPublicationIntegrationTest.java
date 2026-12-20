package com.linh.document.services.extraction.impl;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

import com.linh.document.repository.ExtractionAttemptsRepository;
import com.linh.document.repository.ExtractionMessageAuditRepository;
import com.linh.document.exception.DocumentException;
import com.linh.document.services.business.DocumentOperationsService;
import com.linh.document.services.embedding.EmbeddingProfile;
import com.linh.document.services.embedding.EmbeddingProvider;
import com.linh.document.services.storage.IDocumentObjectStore;
import com.linh.document.utils.IngestionJobIds;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import org.bson.Document;
import org.junit.jupiter.api.Test;
import org.springframework.data.mongodb.MongoTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

class IndexPublicationIntegrationTest extends CommittedExtractionFixture {
    private final String job = IngestionJobIds.forIdentity(id, 1);

    private VersionedEmbeddingWorker worker(double... values) {
        var store = new VersionedVectorStore(mongo);
        store.initializeIndexes();
        return new VersionedEmbeddingWorker(reader, store, (profile, texts) -> List.of(values),
                new EmbeddingProfile("demo", "v1", "index1", 2, 2));
    }

    private Document current() {
        return mongo.getCollection("documents").find(new Document("_id", id)).first();
    }

    @Test void publishesOnceAndKeepsVerifiedSourceAckable() {
        var coordinator = new IndexPublication(mongo, worker(3, 4));
        coordinator.processNext(job);
        coordinator.processNext(job);
        var doc = current();
        assertEquals("READY", doc.getString("indexStatus"));
        assertEquals("COMPLETED", doc.getString("status"));
        assertEquals(operation, doc.getString("activeGeneration"));
        assertEquals(1, doc.getInteger("chunkCount"));
        assertEquals(1, mongo.getCollection(VersionedVectorStore.VECTORS).countDocuments(new Document("documentId", id)));
        var audits = new ExtractionMessageAuditRepository(mongo);
        assertEquals("SAME_SOURCE_EXTRACTION_COMMITTED",
                audits.observeDuplicate("document-ingestion", id, "1-0", tenant, id, 1, job));
        assertTrue(audits.hasVerifiedExtractionCommit("document-ingestion", id, "1-0", tenant, id, 1, job, operation));
        assertFalse(audits.hasVerifiedExtractionCommit("document-ingestion", id, "1-0", tenant, id, 1, job, "stale"));
    }

    @Test void refusesMissingVectorsAndStaleClaim() throws Exception {
        var worker = worker(1, 0);
        var coordinator = new IndexPublication(mongo, worker);
        mongo.getCollection(ExtractionAttemptsRepository.COLLECTION).updateOne(new Document("_id", job),
                new Document("$set", new Document("publishState", "PENDING").append("publishClaim", "claim")
                        .append("publishAfter", new java.util.Date(System.currentTimeMillis() + 60000))));
        assertThrows(IllegalStateException.class, () -> coordinator.publish(source, operation, "claim"));
        worker.stage(source, operation);
        assertThrows(IllegalStateException.class, () -> coordinator.publish(source, operation, "expired"));
        assertEquals("PROCESSING", current().getString("status"));
        assertNull(current().get("indexStatus"));
    }

    private DocumentOperationsService operations() {
        var storage = mock(IDocumentObjectStore.class);
        when(storage.exists(anyString())).thenReturn(true);
        return new DocumentOperationsService(mongo, new TransactionTemplate(new MongoTransactionManager(factory)),
                storage, true, true, true);
    }

    private Document ledger() {
        return mongo.getCollection(ExtractionAttemptsRepository.COLLECTION).find(new Document("_id", job)).first();
    }

    private void makeDue() {
        mongo.getCollection(ExtractionAttemptsRepository.COLLECTION).updateOne(new Document("_id", job)
                .append("publishState", "PENDING"), new Document("$set", new Document("publishAfter", new java.util.Date(0))));
    }

    @Test void outageBacksOffThenUserCanRetryWithoutExtractingAgain() {
        var down = new AtomicBoolean(true);
        var calls = new AtomicInteger();
        var store = new VersionedVectorStore(mongo);
        store.initializeIndexes();
        var worker = new VersionedEmbeddingWorker(reader, store, (profile, texts) -> {
            calls.incrementAndGet();
            if (down.get()) throw new EmbeddingProvider.Unavailable();
            return List.of(new double[]{3, 4});
        }, new EmbeddingProfile("demo", "v1", "index1", 2, 2));
        var coordinator = new IndexPublication(mongo, worker);
        for (int i = 1; i < IndexPublication.MAX_ATTEMPTS; i++) {
            coordinator.processNext(job);
            assertEquals("PENDING", ledger().get("publishState"));
            assertEquals("PROCESSING", current().getString("status"));
            int before = calls.get();
            coordinator.processNext(job);
            assertEquals(before, calls.get(), "Backoff must hold the next call");
            makeDue();
        }
        coordinator.processNext(job);
        assertEquals("DEAD_LETTER", ledger().get("publishState"));
        assertEquals("INDEXING_FAILED", current().getString("failureCode"));
        assertTrue(DocumentOperationsService.retryable(current().getString("failureCode")));
        assertEquals("INGESTION_FAILED", DocumentOperationsService.failureView("INDEXING_FAILED").get("reasonCode"));

        // A leftover staged vector from another model output must not block the retry.
        mongo.getCollection(VersionedVectorStore.VECTORS).insertOne(IndexPublication.generation(source, operation, worker.profile())
                .append("chunkId", "leftover").append("payload", new Document("text", "old")));
        var operations = operations();
        var failed = current();
        var accepted = operations.reprocess(failed, "actor", "retry-index");
        assertEquals("PROCESSING", accepted.get("status"));
        assertEquals(accepted, operations.reprocess(failed, "actor", "retry-index"));
        down.set(false);
        coordinator.processNext(job);
        assertEquals("READY", current().getString("indexStatus"));
        assertEquals("COMPLETED", current().getString("status"));
        assertNull(current().get("failureCode"));
        assertEquals(operation, current().getString("activeGeneration"));
        assertEquals(accepted.get("attemptId"), current().getString("currentAttemptId"));
        var attempt = mongo.getCollection("ingestion_attempts").find(new Document("_id", accepted.get("attemptId"))).first();
        assertEquals("COMPLETED", attempt.getString("status"));
        assertEquals(1, attempt.getInteger("chunkCount"));
        assertTrue(new ExtractionMessageAuditRepository(mongo).hasVerifiedExtractionCommit(
                "document-ingestion", id, "1-0", tenant, id, 1, job, operation));
    }

    private List<Document> notifications() {
        return mongo.getCollection("notification_outbox").find(new Document("event.resourceId", id))
                .sort(new Document("createdAt", 1)).map(row -> row.get("event", Document.class)).into(new java.util.ArrayList<>());
    }

    private void owner(String user) {
        mongo.getCollection("documents").updateOne(new Document("_id", id),
                new Document("$set", new Document("uploaderUserId", user)));
    }

    @Test void notifiesOwnerOncePerOutcomeIncludingRetry() {
        owner("a".repeat(24));
        new IndexPublication(mongo, worker(1), true).processNext(job);
        assertEquals(1, notifications().size());
        assertEquals("document.failed", notifications().getFirst().getString("kind"));
        var accepted = operations().reprocess(current(), "actor", "notify-retry");
        var coordinator = new IndexPublication(mongo, worker(3, 4), true);
        coordinator.processNext(job);
        coordinator.processNext(job);
        var events = notifications();
        assertEquals(2, events.size());
        var completed = events.getLast();
        assertEquals("document.completed", completed.getString("kind"));
        assertEquals("document:" + accepted.get("attemptId"), completed.getString("id"));
        assertEquals("a".repeat(24), completed.getString("recipientUserId"));
        assertEquals(tenant, completed.getString("tenantId"));
        assertEquals("course", completed.getString("courseId"));
    }

    @Test void staysSilentWhileDisabledOrRolledBack() {
        owner("b".repeat(24));
        mongo.getCollection("ingestion_jobs").updateOne(new Document("_id", job),
                new Document("$set", new Document("attemptToken", "newer")));
        new IndexPublication(mongo, worker(3, 4), true).processNext(job);
        assertTrue(notifications().isEmpty());
        mongo.getCollection("ingestion_jobs").updateOne(new Document("_id", job),
                new Document("$set", new Document("attemptToken", operation)));
        makeDue();
        new IndexPublication(mongo, worker(3, 4)).processNext(job);
        assertEquals("READY", current().getString("indexStatus"));
        assertTrue(notifications().isEmpty());
    }

    @Test void retryIsRefusedAfterDeletionOrWithoutCommittedExtraction() {
        new IndexPublication(mongo, worker(1)).processNext(job);
        var failed = current();
        var operations = operations();
        mongo.getCollection(ExtractionAttemptsRepository.COLLECTION).updateOne(new Document("_id", job),
                new Document("$set", new Document("publishState", "READY")));
        assertEquals("REPROCESS_NOT_ALLOWED", assertThrows(DocumentException.class,
                () -> operations.reprocess(failed, "actor", "wrong-state")).code());
        assertEquals("FAILED", current().getString("status"));
        mongo.getCollection("documents").updateOne(new Document("_id", id),
                new Document("$set", new Document("status", "DELETING")));
        assertThrows(DocumentException.class, () -> operations.reprocess(failed, "actor", "deleted"));
        assertEquals("DELETING", current().getString("status"));
    }

    @Test void backoffIsBounded() {
        assertEquals(30_000, IndexPublication.backoffMillis(1));
        assertEquals(60_000, IndexPublication.backoffMillis(2));
        assertEquals(900_000, IndexPublication.backoffMillis(6));
        assertEquals(900_000, IndexPublication.backoffMillis(Integer.MAX_VALUE));
    }

    @Test void wrongDimensionGoesToDeadLetterWithoutPublishing() {
        new IndexPublication(mongo, worker(1)).processNext(job);
        var attempt = mongo.getCollection(ExtractionAttemptsRepository.COLLECTION).find(new Document("_id", job)).first();
        assertEquals("DEAD_LETTER", attempt.get("publishState"));
        assertEquals("FAILED", current().getString("status"));
        assertTrue(new ExtractionMessageAuditRepository(mongo).hasVerifiedExtractionCommit(
                "document-ingestion", id, "1-0", tenant, id, 1, job, operation));
        assertNull(current().get("activeGeneration"));
    }
}
