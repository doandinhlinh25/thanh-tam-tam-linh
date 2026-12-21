package com.linh.document.services.extraction.impl;

import static org.junit.jupiter.api.Assertions.*;

import com.linh.document.services.authorization.AuthorizedActor;
import com.linh.document.services.chunking.ChunkSource;
import com.linh.document.services.embedding.EmbeddingProfile;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Random;
import org.bson.Document;
import org.junit.jupiter.api.Test;

/** Opt-in serial scan benchmark on disposable MongoDB. Inference and Tenant are fixed fixtures. */
class CourseVectorSearchLoadIT extends CommittedExtractionFixture {
    private static final String DIMENSION_PROPERTY = "load.dimension";
    private static final int DEFAULT_DIMENSION = 384;
    private static final int BATCH_SIZE = 8;

    @Test void measurePublishedCourse() {
        var profile = new EmbeddingProfile("synthetic", "v1", "load",
                Integer.getInteger(DIMENSION_PROPERTY, DEFAULT_DIMENSION), BATCH_SIZE);
        var store = new VersionedVectorStore(mongo);
        store.initializeIndexes();
        var random = new Random(20261221L);
        double[] query = random.doubles(profile.dimension(), -1, 1).toArray();
        var worker = new VersionedEmbeddingWorker(reader, store, (p, texts) -> List.of(query), profile);
        var service = new CourseVectorSearch(mongo, worker, (tenantId, courseId, proof) ->
                new AuthorizedActor("actor", tenant, "course", Instant.now().plusSeconds(60), Instant.now()));
        var request = new CourseVectorSearch.Request("load", "course_only", tenant, "course", "actor",
                "chat:ask", "synthetic", 10, "load");
        var documents = mongo.getCollection("documents");
        var vectors = mongo.getCollection(VersionedVectorStore.VECTORS);
        var scope = new Document("tenantId", tenant).append("indexVersion", "load");
        try {
            for (int d = 1; d <= 50; d++) {
                String key = id + "-" + d;
                var source = new ChunkSource(tenant, "course", key, 1);
                var generation = IndexPublication.generation(source, operation, profile);
                var rows = new ArrayList<Document>();
                for (int n = 0; n < 100; n++) {
                    var vector = profile.normalize(d == 1 && n == 0 ? query
                            : random.doubles(profile.dimension(), -1, 1).toArray());
                    var payload = new Document("dimension", profile.dimension()).append("metric", "cosine")
                            .append("pageFrom", 1).append("pageTo", 1).append("vector", vector)
                            .append("text", "synthetic ".repeat(100));
                    rows.add(new Document(generation).append("chunkId", key + "-" + n).append("payload", payload));
                }
                vectors.insertMany(rows);
                documents.insertOne(new Document("_id", key).append("tenantId", tenant).append("courseId", "course")
                        .append("accessScope", "COURSE").append("status", "COMPLETED").append("indexStatus", "READY")
                        .append("activeVectorIndex", generation).append("activeGeneration", operation)
                        .append("documentVersion", 1).append("fileName", "load.pdf").append("chunkCount", 100)
                        .append("uploaderUserId", "load").append("idempotencyKey", key).append("storageKey", key));
                if (d != 1 && d != 10 && d != 50) continue;
                long[] elapsed = new long[30];
                for (int i = -3; i < elapsed.length; i++) {
                    long start = System.nanoTime();
                    var result = service.search(request, "fixture");
                    if (i >= 0) elapsed[i] = System.nanoTime() - start;
                    assertEquals(10, result.candidates().size());
                    assertEquals(id + "-1-0", result.candidates().getFirst().chunkId());
                }
                Arrays.sort(elapsed);
                System.out.printf(Locale.ROOT, "SCAN dimension=%d vectors=%d n=30 p50_ms=%.2f p95_ms=%.2f%n",
                        profile.dimension(), d * 100, elapsed[14] / 1e6, elapsed[28] / 1e6);
            }
        } finally {
            documents.deleteMany(new Document("tenantId", tenant).append("activeVectorIndex.indexVersion", "load"));
            vectors.deleteMany(scope);
        }
    }
}
