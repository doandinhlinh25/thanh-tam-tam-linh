package com.linh.document.services.extraction.impl;

import com.linh.document.repository.DocumentsRepository;
import com.linh.document.services.chunking.ChunkSource;
import com.linh.document.services.chunking.DocumentChunk;
import com.linh.document.services.embedding.EmbeddingProfile;
import com.mongodb.ClientSessionOptions;
import com.mongodb.ReadConcern;
import com.mongodb.TransactionOptions;
import com.mongodb.WriteConcern;
import com.mongodb.client.model.IndexOptions;
import com.mongodb.client.model.Indexes;
import java.util.List;
import org.bson.Document;
import org.springframework.data.mongodb.core.MongoTemplate;

/** Document-owned staging store. A staged batch is never a published search result. */
public final class VersionedVectorStore {
    static final String VECTORS = "document_chunk_vectors";
    private final MongoTemplate mongo;

    public VersionedVectorStore(MongoTemplate mongo) {
        this.mongo = mongo;
    }

    /** MongoDB migration 002. Repeatable, never drops data or existing indexes. */
    public void initializeIndexes() {
        mongo.getCollection(VECTORS).createIndex(Indexes.ascending("tenantId", "courseId", "documentId",
                "documentVersion", "operationId", "model", "revision", "indexVersion", "chunkId"),
                new IndexOptions().name("d05_generation_chunk").unique(true));
    }

    void stage(ChunkSource source, String operation, EmbeddingProfile profile,
            List<DocumentChunk> chunks, List<double[]> vectors) {
        if (chunks.isEmpty() || chunks.size() > profile.batchSize() || chunks.size() != vectors.size())
            throw new IllegalArgumentException("Incomplete embedding batch");
        var normalized = vectors.stream().map(profile::normalize).toList();
        var factory = mongo.getMongoDatabaseFactory();
        var db = factory.getMongoDatabase();
        try (var session = factory.getSession(ClientSessionOptions.builder().build())) {
            session.withTransaction(() -> {
                CommittedChunkReader.requireCommitted(db, session, source, operation);
                // Force a write conflict with a concurrent deletion or version change.
                var guard = new Document("_id", source.documentId()).append("tenantId", source.tenantId())
                        .append("courseId", source.courseId()).append("documentVersion", source.documentVersion())
                        .append("status", "PROCESSING");
                var fence = db.getCollection(DocumentsRepository.DOCUMENTS).updateOne(session, guard,
                        new Document("$inc", new Document("embeddingFence", 1L)));
                if (fence.getMatchedCount() != 1) throw new IllegalStateException("Stale embedding generation");
                var rows = db.getCollection(VECTORS);
                var generation = new Document("tenantId", source.tenantId()).append("courseId", source.courseId())
                        .append("documentId", source.documentId()).append("documentVersion", source.documentVersion())
                        .append("operationId", operation).append("model", profile.model())
                        .append("revision", profile.revision()).append("indexVersion", profile.indexVersion());
                for (int i = 0; i < chunks.size(); i++) {
                    var chunk = chunks.get(i);
                    if (!source.equals(chunk.source())) throw new IllegalArgumentException("Mixed chunk sources");
                    var key = new Document(generation).append("chunkId", chunk.chunkId());
                    var payload = new Document("chunkIndex", chunk.chunkIndex()).append("text", chunk.text())
                            .append("pageFrom", chunk.pageFrom()).append("pageTo", chunk.pageTo())
                            .append("tokenizerVersion", chunk.tokenizerVersion())
                            .append("chunkerVersion", chunk.chunkerVersion()).append("dimension", profile.dimension())
                            .append("metric", "cosine").append("vector", normalized.get(i));
                    var existing = rows.find(session, key).first();
                    if (existing == null) {
                        rows.insertOne(session, new Document(key).append("payload", payload));
                    } else if (!payload.equals(existing.get("payload"))) {
                        throw new IllegalStateException("Conflicting embedding replay");
                    }
                }
                return true;
            }, TransactionOptions.builder().readConcern(ReadConcern.SNAPSHOT)
                    .writeConcern(WriteConcern.MAJORITY).build());
        }
    }
}
