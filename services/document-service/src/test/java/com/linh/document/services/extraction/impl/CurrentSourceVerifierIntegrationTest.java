package com.linh.document.services.extraction.impl;

import static org.junit.jupiter.api.Assertions.*;
import com.linh.document.exception.DocumentException;
import com.linh.document.services.authorization.AuthorizedActor;
import com.linh.document.services.embedding.EmbeddingProfile;
import com.linh.document.utils.IngestionJobIds;
import java.time.Instant;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;
import org.bson.Document;
import org.junit.jupiter.api.*;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

/** Real extraction/publication and Mongo snapshots; only embedding and Tenant identity are fixtures. */
class CurrentSourceVerifierIntegrationTest extends PdfExtractionFixture {
    private static final String TENANT = "1".repeat(24), COURSE = "2".repeat(24), ACTOR = "3".repeat(24);
    private final AtomicInteger checks = new AtomicInteger();
    private CurrentSourceVerifier verifier;
    private CurrentSourceVerifier.Request request;
    private Runnable onRecheck = () -> { };
    private boolean revoke;

    CurrentSourceVerifierIntegrationTest() { super(TENANT, COURSE); }

    @AfterEach void removeOwnedPublishedSource() {
        mongo.getCollection("documents").deleteOne(new Document("_id", id));
        mongo.getCollection(VersionedVectorStore.VECTORS).deleteMany(new Document("documentId", id));
    }

    @BeforeEach void publish() throws Exception {
        try (var pdf = getClass().getResourceAsStream("/upload-r1.pdf")) { extractPdf(pdf.readAllBytes()); }
        var store = new VersionedVectorStore(mongo);
        store.initializeIndexes();
        var worker = new VersionedEmbeddingWorker(reader, store,
                (profile, texts) -> texts.stream().map(text -> new double[]{1, 0}).toList(),
                new EmbeddingProfile("demo", "r1", "idx", 2, 2));
        var chunk = reader.read(source, operation).getFirst();
        new IndexPublication(mongo, worker).processNext(IngestionJobIds.forIdentity(id, 1));
        request = new CurrentSourceVerifier.Request("request-final", TENANT, COURSE, ACTOR, "chat:ask",
                List.of(new CurrentSourceVerifier.Source(id, 1, "ev1_" + "a".repeat(64), chunk.chunkId(),
                        chunk.pageFrom(), chunk.pageTo(), "idx", CurrentSourceVerifier.checksum(chunk.text()))));
        verifier = new CurrentSourceVerifier(mongo, worker, (tenantId, courseId, proof) -> {
            assertEquals("proof", proof);
            boolean second = checks.incrementAndGet() == 2;
            if (second) onRecheck.run();
            return new AuthorizedActor(second && revoke ? "other" : ACTOR, TENANT, COURSE,
                    Instant.now().plusSeconds(60), Instant.now());
        });
    }

    @Test void exactCurrentSourceIsReturnedOnlyAfterTwoLiveChecks() {
        var result = verifier.verify(request, "proof");
        assertTrue(result.allowed());
        assertEquals(request.sources(), result.sources());
        assertEquals(2, checks.get());
    }

    @Test void revocationAfterSnapshotIsDenied() {
        revoke = true;
        assertThrows(DocumentException.class, () -> verifier.verify(request, "proof"));
        assertEquals(2, checks.get());
    }

    @ParameterizedTest
    @ValueSource(strings = {"delete", "version", "course", "tenant", "private", "generation", "index", "chunk", "text", "page"})
    void changedSourcesAfterAuthorityRecheckNeverPass(String change) {
        onRecheck = () -> {
            var docs = mongo.getCollection("documents");
            var vectors = mongo.getCollection(VersionedVectorStore.VECTORS);
            var filter = new Document("_id", id);
            switch (change) {
                case "delete" -> docs.deleteOne(filter);
                case "version" -> docs.updateOne(filter, new Document("$set", new Document("documentVersion", 2)));
                case "course" -> docs.updateOne(filter, new Document("$set", new Document("courseId", "4".repeat(24))));
                case "tenant" -> docs.updateOne(filter, new Document("$set", new Document("tenantId", "4".repeat(24))));
                case "private" -> docs.updateOne(filter, new Document("$set", new Document("accessScope", "PERSONAL")));
                case "generation" -> docs.updateOne(filter, new Document("$set", new Document("activeGeneration", "other")));
                case "index" -> docs.updateOne(filter, new Document("$set", new Document("indexStatus", "PENDING")));
                case "chunk" -> vectors.deleteMany(new Document("documentId", id));
                case "text" -> vectors.updateMany(new Document("documentId", id), new Document("$set", new Document("payload.text", "changed same version")));
                case "page" -> vectors.updateMany(new Document("documentId", id), new Document("$set", new Document("payload.pageFrom", 9)));
                default -> fail("Unknown change");
            }
        };
        var error = assertThrows(DocumentException.class, () -> verifier.verify(request, "proof"));
        assertEquals(403, error.status().value());
    }
}
