package com.linh.document.services.extraction.impl;

import com.linh.document.exception.DocumentException;
import com.linh.document.repository.DocumentsRepository;
import com.linh.document.services.authorization.AuthorizedActor;
import com.linh.document.services.authorization.IDelegatedCourseAuthorizationGateway;
import com.linh.document.services.chunking.ChunkSource;
import com.linh.document.services.embedding.EmbeddingProfile;
import com.mongodb.client.ClientSession;
import com.mongodb.client.MongoDatabase;
import java.time.Instant;
import java.util.Collection;
import java.util.Comparator;
import java.util.List;
import java.util.PriorityQueue;
import java.util.stream.IntStream;
import org.bson.Document;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

/** Exact cosine ranking over published COURSE generations only, with bounded top-K storage. */
@Service
@ConditionalOnProperty(name = {"document.embedding.enabled", "document.delegation.enabled"})
public final class CourseVectorSearch {
    private static final Logger LOG = LoggerFactory.getLogger(CourseVectorSearch.class);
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

    private final String queryInstruction;

    public CourseVectorSearch(MongoTemplate mongo, VersionedEmbeddingWorker worker,
            IDelegatedCourseAuthorizationGateway gateway) {
        this(mongo, worker, gateway, "");
    }

    @Autowired
    public CourseVectorSearch(MongoTemplate mongo, VersionedEmbeddingWorker worker,
            IDelegatedCourseAuthorizationGateway gateway,
            @Value("${document.embedding.query-instruction:}") String instruction) {
        this.queryInstruction = instruction.replace("\\n", "\n").strip();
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

    private static final String PROBE_INPUT = "index readiness";
    private static final int SINGLE_INPUT = 1;

    /** Service-wide profile without tenant, document or vector content. */
    public record IndexStatus(String indexVersion, String embeddingModelVersion, int dimension,
            boolean aclBeforeTopK, boolean ready) { }

    /** Check a published generation and validate a live embedding against its configured width. */
    public IndexStatus indexStatus() {
        var profile = worker.profile();
        return new IndexStatus(profile.indexVersion(), profile.model() + "@" + profile.revision(),
                profile.dimension(), true, validGeneration(profile));
    }

    private boolean validGeneration(EmbeddingProfile profile) {
        try {
            var generation = publishedProfile()
                    .append("activeGeneration", new Document("$regex", ".+"))
                    .append("$expr", new Document("$eq", List.of("$activeGeneration", "$activeVectorIndex.operationId")));
            if (mongo.getCollection(DocumentsRepository.DOCUMENTS).find(generation)
                    .projection(new Document("_id", 1)).first() == null) return false;
            var vectors = worker.provider().embed(profile, List.of(PROBE_INPUT));
            if (vectors.size() != SINGLE_INPUT) return false;
            profile.normalize(vectors.getFirst());
            return true;
        } catch (RuntimeException unavailable) {
            return false;
        }
    }

    private Document eligible(Request request) {
        return publishedProfile().append("tenantId", request.tenantId()).append("courseId", request.courseId());
    }

    private Document publishedProfile() {
        var profile = worker.profile();
        return new Document("accessScope", "COURSE").append("status", "COMPLETED").append("indexStatus", "READY")
                .append("activeVectorIndex.model", profile.model()).append("activeVectorIndex.revision", profile.revision())
                .append("activeVectorIndex.indexVersion", profile.indexVersion());
    }

    public Result search(Request request, String proof) {
        authorize(request, proof);
        var profile = worker.profile();
        if (request.expectedIndexVersion() != null && !request.expectedIndexVersion().equals(profile.indexVersion()))
            throw new DocumentException(HttpStatus.CONFLICT, "INDEX_VERSION_MISMATCH", "Index version mismatch");
        String input = queryInstruction.isEmpty() ? request.query() : queryInstruction + " " + request.query();
        var embeddings = worker.provider().embed(profile, List.of(input));
        if (embeddings.size() != 1) throw unavailable();
        var query = profile.normalize(embeddings.getFirst());
        var hits = ConsistentSnapshot.read(mongo, (db, session) -> {
            var top = new PriorityQueue<Hit>(BEST.reversed());
            int usable = 0, broken = 0;
            try (var docs = db.getCollection(DocumentsRepository.DOCUMENTS).find(session, eligible(request)).iterator()) {
                while (docs.hasNext()) {
                    var doc = docs.next();
                    var ranked = rank(db, session, request, profile, query, doc);
                    if (ranked == null) {
                        broken++;
                        // Identifiers only. Text, vectors and the question never enter logs.
                        LOG.warn("Skipped document {} version {} with an inconsistent published index",
                                doc.getString("_id"), doc.get("documentVersion"));
                        continue;
                    }
                    usable++;
                    for (var hit : ranked) offer(top, hit, request.candidateK());
                }
            }
            // Nothing trustworthy to rank is an outage, not an empty answer.
            if (usable == 0 && broken > 0) throw unavailable();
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

    private static void offer(PriorityQueue<Hit> top, Hit hit, int limit) {
        top.add(hit);
        if (top.size() > limit) top.remove();
    }

    /** Best hits of one document, or null when its published generation is incomplete or malformed. */
    private static Collection<Hit> rank(MongoDatabase db, ClientSession session, Request request,
            EmbeddingProfile profile, List<Double> query, Document doc) {
        if (!(doc.get("documentVersion") instanceof Integer version) || !(doc.get("chunkCount") instanceof Integer expected)
                || !(doc.get("activeGeneration") instanceof String operation) || operation.isBlank()) return null;
        var source = new ChunkSource(request.tenantId(), request.courseId(), doc.getString("_id"), version);
        var generation = IndexPublication.generation(source, operation, profile);
        if (!generation.equals(doc.get("activeVectorIndex"))) return null;
        var best = new PriorityQueue<Hit>(BEST.reversed());
        int count = 0;
        try (var rows = db.getCollection(VersionedVectorStore.VECTORS).find(session, generation).iterator()) {
            while (rows.hasNext()) {
                var row = rows.next();
                if (!(row.get("payload") instanceof Document payload)
                        || !Integer.valueOf(profile.dimension()).equals(payload.get("dimension"))
                        || !"cosine".equals(payload.get("metric"))
                        || !(payload.get("pageFrom") instanceof Integer from) || !(payload.get("pageTo") instanceof Integer to)
                        || !IndexPublication.isUnitVector(payload, profile.dimension())) return null;
                var vector = payload.getList("vector", Double.class);
                double score = 0;
                for (int i = 0; i < query.size(); i++) score += query.get(i) * vector.get(i);
                offer(best, new Hit(source, operation, doc.getString("fileName"), row.getString("chunkId"), from, to,
                        payload.getString("text"), score), request.candidateK());
                count++;
            }
        }
        return count > 0 && count == expected ? best : null;
    }

    private static DocumentException unavailable() {
        return new DocumentException(HttpStatus.SERVICE_UNAVAILABLE, "RETRIEVAL_UNAVAILABLE", "Index unavailable");
    }
}
