package com.linh.document.services.extraction.impl;

import static org.junit.jupiter.api.Assertions.*;

import com.linh.document.services.embedding.EmbeddingProfile;
import com.linh.document.services.embedding.EmbeddingProvider;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;
import org.bson.Document;
import org.junit.jupiter.api.*;

class VersionedEmbeddingWorkerIntegrationTest extends CommittedExtractionFixture {
    private final AtomicInteger calls = new AtomicInteger();

    private int run(EmbeddingProvider provider) throws InterruptedException {
        var store = new VersionedVectorStore(mongo);
        store.initializeIndexes();
        return new VersionedEmbeddingWorker(reader, store, provider, new EmbeddingProfile("demo", "r1", "idx", 2, 4))
                .stage(source, operation);
    }

    @Test void retriesTransientErrorsWithoutPublishing() throws Exception {
        assertEquals(1, run((profile, texts) -> {
            if (calls.incrementAndGet() < 3) throw new EmbeddingProvider.Unavailable();
            return List.of(new double[]{1, 0});
        }));
        assertEquals(3, calls.get());
        assertEquals("PROCESSING", mongo.getCollection("documents").find(new Document("_id", id)).first().get("status"));
    }

    @Test void stopsAfterThreeFailures() {
        assertThrows(EmbeddingProvider.Unavailable.class, () -> run((profile, texts) -> {
            calls.incrementAndGet();
            throw new EmbeddingProvider.Unavailable();
        }));
        assertEquals(3, calls.get());
        assertEmpty();
    }

    @Test void permanentMismatchIsNotRetried() {
        assertThrows(IllegalArgumentException.class, () -> run((profile, texts) -> {
            calls.incrementAndGet();
            return List.of(new double[]{1});
        }));
        assertEquals(1, calls.get());
        assertEmpty();
    }

    @Test void rejectsDeletionDuringInference() {
        assertThrows(IllegalStateException.class, () -> run((profile, texts) -> {
            mongo.getCollection("documents").updateOne(new Document("_id", id),
                    new Document("$set", new Document("status", "DELETING")));
            return List.of(new double[]{1, 0});
        }));
        assertEmpty();
    }

    @Test void rejectsAuditLossDuringInference() {
        assertThrows(IllegalStateException.class, () -> run((profile, texts) -> {
            mongo.getCollection("extraction_message_audit").deleteOne(new Document("documentId", id));
            return List.of(new double[]{1, 0});
        }));
        assertEmpty();
    }

    private void assertEmpty() {
        assertEquals(0, mongo.getCollection(VersionedVectorStore.VECTORS).countDocuments(new Document("documentId", id)));
    }
}
