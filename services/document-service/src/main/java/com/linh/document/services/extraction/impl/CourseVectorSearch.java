package com.linh.document.services.extraction.impl;

import com.linh.document.exception.DocumentException;
import com.linh.document.repository.DocumentsRepository;
import com.linh.document.services.authorization.AuthorizedActor;
import com.linh.document.services.authorization.IDelegatedCourseAuthorizationGateway;
import com.linh.document.services.chunking.ChunkSource;
import java.time.Instant;
import java.util.Comparator;
import java.util.List;
import java.util.PriorityQueue;
import java.util.stream.IntStream;
import org.bson.Document;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

/** Exact cosine ranking over published COURSE generations only, with bounded top-K storage. */
@Service
@ConditionalOnProperty(name = {"document.embedding.enabled", "document.delegation.enabled"})
public final class CourseVectorSearch {
    public record Request(String requestId, String scope, String tenantId, String courseId, String actorUserId,
            String action, String query, int candidateK, String expectedIndexVersion) { }
    public record Candidate(String tenantId, String courseId, String chunkId, String documentId, int documentVersion,
            String documentName, int pageFrom, int pageTo, String text, double retrievalScore, int rank) { }
    public record Result(String requestId, String indexVersion, String embeddingModelVersion,
            List<Candidate> candidates) { }
    private record Hit(ChunkSource source, String generation, String name, String chunkId, int from, int to,
            String text, double score) {
        Candidate ranked(int rank) {
            return new Candidate(source.tenantId(), source.courseId(), chunkId, source.documentId(),
                    source.documentVersion(), name, from, to, text, score, rank);
        }
    }
    private static final Comparator<Hit> BEST = Comparator.comparingDouble(Hit::score).reversed()
            .thenComparing(Hit::chunkId).thenComparing(hit -> hit.source().documentId());
    private final MongoTemplate mongo;
    private final VersionedEmbeddingWorker worker;
    private final IDelegatedCourseAuthorizationGateway gateway;

    public CourseVectorSearch(MongoTemplate mongo, VersionedEmbeddingWorker worker,
            IDelegatedCourseAuthorizationGateway gateway) {
        this.mongo = mongo;
        this.worker = worker;
        this.gateway = gateway;
    }

    private void authorize(Request request, String proof) {
        AuthorizedActor actor = gateway.authorize(request.tenantId(), request.courseId(), proof);
        if (!request.actorUserId().equals(actor.actorId()) || !request.tenantId().equals(actor.tenantId())
                || !request.courseId().equals(actor.courseId()) || !actor.expiresAt().isAfter(Instant.now()))
            throw new DocumentException(HttpStatus.FORBIDDEN, "ACCESS_DENIED", "Access denied");
    }

    private Document eligible(Request request) {
        var profile = worker.profile();
        return new Document("tenantId", request.tenantId()).append("courseId", request.courseId())
                .append("accessScope", "COURSE").append("status", "COMPLETED").append("indexStatus", "READY")
                .append("activeVectorIndex.model", profile.model()).append("activeVectorIndex.revision", profile.revision())
                .append("activeVectorIndex.indexVersion", profile.indexVersion());
    }

    public Result search(Request request, String proof) {
        authorize(request, proof);
        var profile = worker.profile();
        if (request.expectedIndexVersion() != null && !request.expectedIndexVersion().equals(profile.indexVersion()))
            throw new DocumentException(HttpStatus.CONFLICT, "INDEX_VERSION_MISMATCH", "Index version mismatch");
        var embeddings = worker.provider().embed(profile, List.of(request.query()));
        if (embeddings.size() != 1) throw unavailable();
        var query = profile.normalize(embeddings.getFirst());
        var hits = ConsistentSnapshot.read(mongo, (db, session) -> {
            var top = new PriorityQueue<Hit>(BEST.reversed());
            var vectors = db.getCollection(VersionedVectorStore.VECTORS);
            try (var docs = db.getCollection(DocumentsRepository.DOCUMENTS).find(session, eligible(request)).iterator()) {
                while (docs.hasNext()) {
                    var doc = docs.next();
                    var source = new ChunkSource(request.tenantId(), request.courseId(), doc.getString("_id"),
                            doc.getInteger("documentVersion"));
                    String operation = doc.getString("activeGeneration");
                    if (operation == null || operation.isBlank()) throw unavailable();
                    var generation = IndexPublication.generation(source, operation, profile);
                    if (!generation.equals(doc.get("activeVectorIndex"))) throw unavailable();
                    int count = 0;
                    try (var rows = vectors.find(session, generation).iterator()) {
                        while (rows.hasNext()) {
                            var row = rows.next();
                            var payload = row.get("payload", Document.class);
                            if (payload.getInteger("dimension") != profile.dimension()
                                    || !"cosine".equals(payload.getString("metric"))) throw unavailable();
                            var vector = IndexPublication.unitVector(payload, profile.dimension());
                            double score = 0;
                            for (int i = 0; i < query.size(); i++) score += query.get(i) * vector.get(i);
                            top.add(new Hit(source, operation, doc.getString("fileName"), row.getString("chunkId"),
                                    payload.getInteger("pageFrom"), payload.getInteger("pageTo"),
                                    payload.getString("text"), score));
                            if (top.size() > request.candidateK()) top.remove();
                            count++;
                        }
                    }
                    if (count == 0 || count != doc.getInteger("chunkCount")) throw unavailable();
                }
            }
            return top.stream().sorted(BEST).toList();
        });
        authorize(request, proof);
        // Revalidate current document ownership after the second Tenant round trip.
        for (var hit : hits) {
            var current = eligible(request).append("_id", hit.source().documentId())
                    .append("documentVersion", hit.source().documentVersion()).append("activeGeneration", hit.generation())
                    .append("activeVectorIndex", IndexPublication.generation(hit.source(), hit.generation(), profile));
            if (mongo.getCollection(DocumentsRepository.DOCUMENTS).find(current).first() == null) throw unavailable();
        }
        return new Result(request.requestId(), profile.indexVersion(), profile.model() + "@" + profile.revision(),
                IntStream.range(0, hits.size()).mapToObj(i -> hits.get(i).ranked(i + 1)).toList());
    }

    private static DocumentException unavailable() {
        return new DocumentException(HttpStatus.SERVICE_UNAVAILABLE, "RETRIEVAL_UNAVAILABLE", "Index unavailable");
    }
}
