package com.linh.document.services.extraction.impl;

import com.linh.document.repository.DocumentsRepository;
import com.linh.document.repository.ExtractionAttemptsRepository;
import com.linh.document.services.business.NotificationOutbox;
import com.linh.document.services.chunking.ChunkSource;
import com.linh.document.services.embedding.EmbeddingProfile;
import com.linh.document.utils.IngestionJobIds;
import com.mongodb.ClientSessionOptions;
import com.mongodb.ReadConcern;
import com.mongodb.TransactionOptions;
import com.mongodb.WriteConcern;
import com.mongodb.client.ClientSession;
import com.mongodb.client.MongoDatabase;
import com.mongodb.client.model.FindOneAndUpdateOptions;
import com.mongodb.client.model.ReturnDocument;
import java.util.Date;
import java.util.List;
import java.util.UUID;
import org.bson.Document;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** Durable extraction polling is independent of Redis delivery and acknowledgement. */
@Component
@EnableScheduling
@ConditionalOnProperty(name = "document.embedding.enabled", havingValue = "true")
public final class IndexPublication {
    /** Backoff of 30s doubling to 15 minutes rides out roughly 45 minutes of provider downtime. */
    static final int MAX_ATTEMPTS = 8;
    private static final long MAX_BACKOFF_MS = 900_000;
    private final MongoTemplate mongo;
    private final VersionedEmbeddingWorker worker;
    private final boolean notificationsEnabled;

    public IndexPublication(MongoTemplate mongo, VersionedEmbeddingWorker worker) {
        this(mongo, worker, false);
    }

    @Autowired
    public IndexPublication(MongoTemplate mongo, VersionedEmbeddingWorker worker,
            @Value("${document.notifications.events-enabled:false}") boolean notificationsEnabled) {
        this.mongo = mongo;
        this.worker = worker;
        this.notificationsEnabled = notificationsEnabled;
    }

    @Scheduled(fixedDelayString = "${document.embedding.poll-ms:5000}")
    public void poll() {
        processNext(null);
    }

    void processNext(String jobId) {
        var attempts = mongo.getCollection(ExtractionAttemptsRepository.COLLECTION);
        String claim = UUID.randomUUID().toString();
        var filter = new Document("state", "EXTRACTED").append("commitPhase", "COMMITTED")
                .append("registration", "D03_REGISTERED")
                .append("$or", List.of(new Document("publishState", new Document("$exists", false)),
                        new Document("publishState", "PENDING").append("publishAfter", new Document("$lte", new Date()))));
        if (jobId != null) filter.append("_id", jobId);
        var attempt = attempts.findOneAndUpdate(filter, new Document("$set", new Document("publishState", "PENDING")
                        .append("publishClaim", claim).append("publishAfter", new Date(System.currentTimeMillis() + 300_000)))
                        .append("$inc", new Document("publishCount", 1)),
                new FindOneAndUpdateOptions().sort(new Document("completedAt", 1)).returnDocument(ReturnDocument.AFTER));
        if (attempt == null) return;
        var owner = new Document("_id", attempt.get("_id")).append("publishClaim", claim)
                .append("attemptToken", attempt.get("attemptToken"));
        boolean permanent = false;
        try {
            var doc = mongo.getCollection(DocumentsRepository.DOCUMENTS)
                    .find(new Document("_id", attempt.get("documentId")).append("tenantId", attempt.get("tenantId"))
                            .append("documentVersion", attempt.get("documentVersion")).append("status", "PROCESSING")).first();
            if (doc == null) throw new IllegalArgumentException("Stale source");
            var source = new ChunkSource(doc.getString("tenantId"), doc.getString("courseId"),
                    doc.getString("_id"), doc.getInteger("documentVersion"));
            String operation = attempt.getString("attemptToken");
            worker.stage(source, operation, () -> {
                var active = new Document(owner).append("publishAfter", new Document("$gt", new Date()));
                if (attempts.updateOne(active, new Document("$set", new Document("publishAfter",
                        new Date(System.currentTimeMillis() + 300_000)))).getMatchedCount() != 1) throw incomplete();
            });
            publish(source, operation, claim);
            return;
        } catch (InterruptedException cancelled) {
            Thread.currentThread().interrupt();
            return;
        } catch (IllegalArgumentException invalid) {
            permanent = true;
        } catch (RuntimeException unavailable) {
            // Leave the committed source intact. No provider payload is logged.
        }
        int count = attempt.getInteger("publishCount");
        String state = permanent || count >= MAX_ATTEMPTS ? "DEAD_LETTER" : "PENDING";
        var update = new Document("$set", new Document("publishState", state)
                .append("publishAfter", new Date(System.currentTimeMillis() + backoffMillis(count)))
                .append("publishFailure", permanent ? "INVALID_INPUT" : "INDEX_UNAVAILABLE"))
                .append("$unset", new Document("publishClaim", ""));
        if ("PENDING".equals(state)) {
            attempts.updateOne(owner, update);
            return;
        }
        var factory = mongo.getMongoDatabaseFactory();
        var db = factory.getMongoDatabase();
        try (var session = factory.getSession(ClientSessionOptions.builder().build())) {
            session.withTransaction(() -> {
                if (attempts.updateOne(session, owner, update).getMatchedCount() != 1) return false;
                String token = attempt.getString("attemptToken");
                var job = new Document("_id", attempt.get("_id")).append("attemptToken", token)
                        .append("tenantId", attempt.get("tenantId")).append("documentId", attempt.get("documentId"))
                        .append("documentVersion", attempt.get("documentVersion")).append("ingestionAuthority", "D03")
                        .append("status", "PROCESSING");
                var doc = new Document("_id", attempt.get("documentId")).append("tenantId", attempt.get("tenantId"))
                        .append("documentVersion", attempt.get("documentVersion")).append("status", "PROCESSING");
                var jobs = db.getCollection(DocumentsRepository.JOBS);
                if (jobs.find(session, job).first() == null) return false;
                var failed = new Document("$set", new Document("status", "FAILED").append("indexStatus", "FAILED")
                        .append("failedGeneration", token).append("failureCode", "INDEXING_FAILED")
                        .append("finishedAt", new Date()).append("updatedAt", new Date()));
                var parent = db.getCollection(DocumentsRepository.DOCUMENTS).findOneAndUpdate(session, doc, failed);
                if (parent == null) return true;
                if (jobs.updateOne(session, job, failed).getMatchedCount() != 1) throw incomplete();
                finishAttempt(db, session, attempt, new Document("status", "FAILED").append("stage", "failed")
                        .append("failureCode", "INDEXING_FAILED"));
                if (notificationsEnabled) NotificationOutbox.record(db, session, parent, attemptId(attempt), "FAILED");
                return true;
            }, TransactionOptions.builder().readConcern(ReadConcern.SNAPSHOT)
                    .writeConcern(WriteConcern.MAJORITY).build());
        }
    }

    void publish(ChunkSource source, String operation, String claim) {
        var factory = mongo.getMongoDatabaseFactory();
        var db = factory.getMongoDatabase();
        var profile = worker.profile();
        try (var session = factory.getSession(ClientSessionOptions.builder().build())) {
            session.withTransaction(() -> {
                var chunks = worker.reader().read(db, session, source, operation);
                var rows = db.getCollection(VersionedVectorStore.VECTORS);
                var generation = generation(source, operation, profile);
                if (rows.countDocuments(session, generation) != chunks.size()) throw incomplete();
                for (var chunk : chunks) {
                    var key = new Document(generation).append("chunkId", chunk.chunkId())
                            .append("payload.chunkIndex", chunk.chunkIndex()).append("payload.text", chunk.text())
                            .append("payload.pageFrom", chunk.pageFrom()).append("payload.pageTo", chunk.pageTo())
                            .append("payload.tokenizerVersion", chunk.tokenizerVersion())
                            .append("payload.chunkerVersion", chunk.chunkerVersion())
                            .append("payload.dimension", profile.dimension()).append("payload.metric", "cosine");
                    var row = rows.find(session, key).first();
                    if (row == null) throw incomplete();
                    if (!isUnitVector(row.get("payload", Document.class), profile.dimension())) throw incomplete();
                }
                String job = IngestionJobIds.forIdentity(source.documentId(), source.documentVersion());
                var owner = new Document("_id", job).append("attemptToken", operation)
                        .append("publishClaim", claim).append("publishState", "PENDING")
                        .append("publishAfter", new Document("$gt", new Date()));
                var ready = new Document("publishState", "READY").append("publishedAt", new Date());
                var attempt = db.getCollection(ExtractionAttemptsRepository.COLLECTION).findOneAndUpdate(session, owner,
                        new Document("$set", ready).append("$unset", new Document("publishClaim", "")
                                .append("publishAfter", "").append("publishFailure", "")));
                if (attempt == null) throw incomplete();
                var completed = new Document("status", "COMPLETED").append("finishedAt", new Date())
                        .append("updatedAt", new Date()).append("chunkCount", chunks.size());
                if (db.getCollection(DocumentsRepository.JOBS).updateOne(session,
                        new Document("_id", job).append("status", "PROCESSING").append("attemptToken", operation),
                        new Document("$set", completed)).getMatchedCount() != 1) throw incomplete();
                var publication = new Document(completed).append("indexStatus", "READY")
                        .append("activeGeneration", operation).append("activeVectorIndex", generation);
                var parent = db.getCollection(DocumentsRepository.DOCUMENTS).findOneAndUpdate(session,
                        new Document("_id", source.documentId()).append("status", "PROCESSING")
                                .append("documentVersion", source.documentVersion()),
                        new Document("$set", publication));
                if (parent == null) throw incomplete();
                finishAttempt(db, session, attempt, new Document("status", "COMPLETED").append("stage", "completed")
                        .append("pageCount", attempt.get("extractionPageCount")).append("chunkCount", chunks.size()));
                if (notificationsEnabled) NotificationOutbox.record(db, session, parent, attemptId(attempt), "COMPLETED");
                return true;
            }, TransactionOptions.builder().readConcern(ReadConcern.SNAPSHOT)
                    .writeConcern(WriteConcern.MAJORITY).build());
        }
    }

    static long backoffMillis(int count) {
        return Math.min(MAX_BACKOFF_MS, 30_000L << Math.min(Math.max(count, 1) - 1, 10));
    }

    /** A manual retry has its own identity; the first publication belongs to the extraction attempt. */
    private static String attemptId(Document ledger) {
        String retry = ledger.getString("publishAttemptId");
        return retry == null ? ledger.getString("attemptToken") : retry;
    }

    /** Closes the user-visible attempt when one exists. Direct uploads have no such row. */
    private static void finishAttempt(MongoDatabase db, ClientSession session, Document ledger, Document outcome) {
        db.getCollection("ingestion_attempts").updateOne(session,
                new Document("_id", attemptId(ledger)).append("tenantId", ledger.get("tenantId"))
                        .append("documentId", ledger.get("documentId"))
                        .append("documentVersion", ledger.get("documentVersion")).append("status", "PROCESSING"),
                new Document("$set", outcome.append("finishedAt", new Date())));
    }

    static Document generation(ChunkSource source, String operation, EmbeddingProfile profile) {
        return new Document("tenantId", source.tenantId()).append("courseId", source.courseId())
                .append("documentId", source.documentId()).append("documentVersion", source.documentVersion())
                .append("operationId", operation).append("model", profile.model())
                .append("revision", profile.revision()).append("indexVersion", profile.indexVersion());
    }

    static boolean isUnitVector(Document payload, int dimension) {
        if (!(payload.get("vector") instanceof List<?> vector) || vector.size() != dimension) return false;
        double norm = 0;
        for (Object value : vector) {
            if (!(value instanceof Double number)) return false;
            norm += number * number;
        }
        return Double.isFinite(norm) && Math.abs(norm - 1) <= 1e-6;
    }

    private static IllegalStateException incomplete() {
        return new IllegalStateException("Incomplete or stale generation");
    }
}
