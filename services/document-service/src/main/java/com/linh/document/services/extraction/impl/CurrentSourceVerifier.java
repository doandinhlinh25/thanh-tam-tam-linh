package com.linh.document.services.extraction.impl;

import com.linh.document.exception.DocumentException;
import com.linh.document.repository.DocumentsRepository;
import com.linh.document.services.authorization.IDelegatedCourseAuthorizationGateway;
import com.linh.document.services.chunking.ChunkSource;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.util.HexFormat;
import java.util.List;
import java.util.concurrent.TimeUnit;
import org.bson.Document;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

/** Checks current published source identity without embeddings, ranking or document text disclosure. */
@Service
@ConditionalOnProperty(name = {"document.embedding.enabled", "document.delegation.enabled"})
public final class CurrentSourceVerifier {
    public record Source(String documentId, int documentVersion, String evidenceId, String chunkId,
            int pageFrom, int pageTo, String indexVersion, String textSha256) { }
    public record Request(String requestId, String tenantId, String courseId, String actorUserId,
            String action, List<Source> sources) { }
    public record Result(String requestId, String tenantId, String courseId, String actorUserId,
            String action, List<Source> sources, boolean allowed) { }
    private final MongoTemplate mongo;
    private final VersionedEmbeddingWorker worker;
    private final IDelegatedCourseAuthorizationGateway gateway;

    public CurrentSourceVerifier(MongoTemplate mongo, VersionedEmbeddingWorker worker,
            IDelegatedCourseAuthorizationGateway gateway) {
        this.mongo = mongo;
        this.worker = worker;
        this.gateway = gateway;
    }

    /** Both authority and database are rechecked after the initial snapshot. No allow cache. */
    public Result verify(Request request, String proof) {
        authorize(request, proof);
        requireCurrent(request);
        authorize(request, proof);
        requireCurrent(request);
        return new Result(request.requestId(), request.tenantId(), request.courseId(), request.actorUserId(),
                request.action(), request.sources(), true);
    }

    private void authorize(Request request, String proof) {
        var actor = gateway.authorize(request.tenantId(), request.courseId(), proof);
        if (!request.actorUserId().equals(actor.actorId()) || !request.tenantId().equals(actor.tenantId())
                || !request.courseId().equals(actor.courseId()) || !actor.expiresAt().isAfter(Instant.now())) deny();
    }

    private void requireCurrent(Request request) {
        boolean current = ConsistentSnapshot.read(mongo, (db, session) -> {
            var profile = worker.profile();
            for (var ref : request.sources()) {
                if (!ref.indexVersion().equals(profile.indexVersion())) return false;
                var filter = new Document("_id", ref.documentId()).append("tenantId", request.tenantId())
                        .append("courseId", request.courseId()).append("documentVersion", ref.documentVersion())
                        .append("accessScope", "COURSE").append("status", "COMPLETED").append("indexStatus", "READY");
                var doc = db.getCollection(DocumentsRepository.DOCUMENTS).find(session, filter)
                        .maxTime(500, TimeUnit.MILLISECONDS).first();
                if (doc == null || !(doc.get("activeGeneration") instanceof String operation) || operation.isBlank())
                    return false;
                var source = new ChunkSource(request.tenantId(), request.courseId(), ref.documentId(), ref.documentVersion());
                var generation = IndexPublication.generation(source, operation, profile);
                if (!generation.equals(doc.get("activeVectorIndex"))) return false;
                var row = db.getCollection(VersionedVectorStore.VECTORS)
                        .find(session, new Document(generation).append("chunkId", ref.chunkId()))
                        .maxTime(500, TimeUnit.MILLISECONDS).first();
                if (row == null || !(row.get("payload") instanceof Document payload)
                        || !Integer.valueOf(ref.pageFrom()).equals(payload.get("pageFrom"))
                        || !Integer.valueOf(ref.pageTo()).equals(payload.get("pageTo"))
                        || !(payload.get("text") instanceof String text)
                        || !ref.textSha256().equals(checksum(text))) return false;
            }
            return true;
        });
        if (!current) deny();
    }

    public static String checksum(String text) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(text.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException unavailable) {
            throw new IllegalStateException("SHA-256 unavailable", unavailable);
        }
    }

    private static void deny() {
        throw new DocumentException(HttpStatus.FORBIDDEN, "SOURCE_ACCESS_DENIED", "Current source access denied");
    }
}
