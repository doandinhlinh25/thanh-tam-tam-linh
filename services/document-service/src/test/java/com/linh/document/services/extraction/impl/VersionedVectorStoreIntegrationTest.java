package com.linh.document.services.extraction.impl;

import static org.junit.jupiter.api.Assertions.*;

import com.linh.document.services.chunking.DocumentChunk;
import com.linh.document.services.embedding.EmbeddingProfile;
import java.util.List;
import java.util.concurrent.Executors;
import org.bson.Document;
import org.junit.jupiter.api.*;

class VersionedVectorStoreIntegrationTest extends CommittedExtractionFixture {
    private final EmbeddingProfile profile = new EmbeddingProfile("demo", "r1", "idx", 2, 4);
    private VersionedVectorStore store;

    @BeforeEach void migrate() {
        store = new VersionedVectorStore(mongo);
        store.initializeIndexes();
        store.initializeIndexes();
    }

    @Test void concurrentReplaysKeepOneRowAndPreserveProvenance() throws Exception {
        var chunks = reader.read(source, operation);
        Runnable write = () -> store.stage(source, operation, profile, chunks, List.of(new double[]{3, 4}));
        try (var pool = Executors.newFixedThreadPool(2)) {
            var first = pool.submit(write);
            var second = pool.submit(write);
            first.get();
            second.get();
        }
        var rows = mongo.getCollection(VersionedVectorStore.VECTORS);
        var filter = new Document("documentId", id);
        assertEquals(1, rows.countDocuments(filter));
        var payload = rows.find(filter).first().get("payload", Document.class);
        assertEquals(List.of(0.6, 0.8), payload.get("vector"));
        assertEquals(1, payload.getInteger("pageFrom"));
        assertEquals(chunks.getFirst().text(), payload.getString("text"));
        store.stage(source, operation, new EmbeddingProfile("demo", "r1", "idx2", 2, 4),
                chunks, List.of(new double[]{1, 0}));
        assertEquals(2, rows.countDocuments(filter));
    }

    @Test void conflictingSecondWriteRollsBackWholeBatch() {
        var chunk = reader.read(source, operation).getFirst();
        var first = new DocumentChunk("new", 1, 1, 1, "other", chunk.tokenizerVersion(), source, chunk.chunkerVersion());
        store.stage(source, operation, profile, List.of(chunk), List.of(new double[]{1, 0}));
        assertThrows(IllegalStateException.class, () -> store.stage(source, operation, profile,
                List.of(first, chunk), List.of(new double[]{1, 0}, new double[]{0, 1})));
        assertEquals(1, mongo.getCollection(VersionedVectorStore.VECTORS).countDocuments(new Document("documentId", id)));
    }
}
