package com.linh.document.services.extraction.impl;

import static org.junit.jupiter.api.Assertions.*;

import com.linh.document.repository.ExtractionAttemptsRepository;
import com.linh.document.repository.ExtractionMessageAuditRepository;
import com.linh.document.services.embedding.EmbeddingProfile;
import com.linh.document.utils.IngestionJobIds;
import java.util.List;
import org.bson.Document;
import org.junit.jupiter.api.Test;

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
