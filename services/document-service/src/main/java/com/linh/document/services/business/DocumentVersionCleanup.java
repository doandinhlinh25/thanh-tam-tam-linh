package com.linh.document.services.business;

import static com.linh.document.services.business.DocumentOperationsService.error;
import static com.linh.document.services.business.DocumentVersionService.*;
import java.time.Instant;
import java.util.*;
import org.bson.Document;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.FindAndModifyOptions;
import org.springframework.data.mongodb.core.query.*;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.*;
import org.springframework.stereotype.Service;
import com.linh.document.services.storage.IDocumentObjectStore;

/** Durable, version-exact compensation. Vector deletion is attested by its owning worker. */
@Service
@EnableScheduling
public class DocumentVersionCleanup {
    private final MongoTemplate mongo;
    private final DocumentOperationsService transactions;
    private final IDocumentObjectStore objects;
    private final boolean enabled, vectorReady;
    public DocumentVersionCleanup(MongoTemplate mongo, DocumentOperationsService transactions, IDocumentObjectStore objects,
            @Value("${document.versions.cleanup-enabled:false}") boolean enabled,
            @Value("${document.versions.vector-cleanup-ready:false}") boolean vectorReady) {
        this.mongo = mongo; this.transactions = transactions; this.objects = objects; this.enabled = enabled; this.vectorReady = vectorReady;
    }

    @Scheduled(fixedDelayString = "${document.versions.cleanup-ms:5000}")
    public void sweep() {
        if (!enabled) return;
        for (int index = 0; index < 10; index++) {
            String owner = UUID.randomUUID().toString(); Date now = new Date();
            var row = mongo.findAndModify(Query.query(new Criteria().andOperator(Criteria.where("state").in("PENDING", "ORPHAN_RECONCILE"),
                    Criteria.where("nextAt").lte(now), new Criteria().orOperator(Criteria.where("claimUntil").exists(false), Criteria.where("claimUntil").lte(now)))),
                    new Update().set("claimOwner", owner).set("claimUntil", Date.from(Instant.now().plusSeconds(180))),
                    FindAndModifyOptions.options().returnNew(true), Document.class, CLEANUP);
            if (row == null) break;
            try {
                boolean allowed = transactions.retryTransaction(() -> fence(row, owner));
                if (!allowed) continue;
                String key = "ORPHAN".equals(row.getString("kind")) ? row.getString("prefix") + "source.pdf" : row.getString("storageKey");
                boolean gone = removeSource(row, key);
                mongo.updateFirst(Query.query(Criteria.where("_id").is(row.getString("_id")).and("claimOwner").is(owner)),
                        new Update().set("state", gone ? "ORPHAN".equals(row.getString("kind")) ? "ORPHAN_RECONCILE" : "VECTOR_PENDING" : "PENDING")
                                .set("blobRemoved", gone).set("nextAt", Date.from(Instant.now().plusSeconds(gone ? 3600 : 5)))
                                .unset("claimOwner").unset("claimUntil").unset("safeFailureCode"), CLEANUP);
            } catch (RuntimeException failure) {
                mongo.updateFirst(Query.query(Criteria.where("_id").is(row.getString("_id")).and("claimOwner").is(owner)),
                        new Update().set("state", "PENDING").set("nextAt", Date.from(Instant.now().plusSeconds(30)))
                                .set("safeFailureCode", "VERSION_CLEANUP_DELAYED").unset("claimOwner").unset("claimUntil"), CLEANUP);
            }
        }
    }

    private boolean fence(Document job, String owner) {
        if ("ORPHAN".equals(job.getString("kind"))) {
            var op = mongo.findById(job.getString("operationId"), Document.class, OPERATIONS);
            if (op == null) throw error(HttpStatus.CONFLICT, "VERSION_DATA_INVALID", "Thiếu reservation nguồn");
            if ("ACCEPTED".equals(op.getString("state"))) {
                release(job, owner, "CANCELLED", 3600); return false;
            }
            if ("UPLOADING".equals(op.getString("state")) && op.getDate("leaseUntil").after(new Date())) {
                release(job, owner, "PENDING", 300); return false;
            }
            mongo.updateFirst(Query.query(Criteria.where("_id").is(op.getString("_id")).and("state").is("UPLOADING")), new Update().set("state", "ABORTED"), OPERATIONS);
        } else if (!"PURGE".equals(job.getString("kind"))) throw error(HttpStatus.CONFLICT, "VERSION_DATA_INVALID", "Loại cleanup không hợp lệ");
        var current = mongo.findOne(Query.query(Criteria.where("_id").is(job.getString("documentId")).and("tenantId").is(job.getString("tenantId"))
                .and("courseId").is(job.getString("courseId"))), Document.class, "documents");
        if (current != null && (Objects.equals(current.get("storageKey"), job.get("storageKey")) ||
                "ORPHAN".equals(job.getString("kind")) && Objects.toString(current.get("storageKey"), "").startsWith(job.getString("prefix")) ||
                "PURGE".equals(job.getString("kind")) && number(current) <= job.getInteger("documentVersion")))
            throw error(HttpStatus.CONFLICT, "CURRENT_VERSION_PROTECTED", "Nguồn hiện hành không được dọn");
        if ("ORPHAN".equals(job.getString("kind")) && mongo.exists(Query.query(Criteria.where("storageKey").regex("^" + java.util.regex.Pattern.quote(job.getString("prefix")))) , VERSIONS))
            throw error(HttpStatus.CONFLICT, "CURRENT_VERSION_PROTECTED", "Nguồn còn được giữ trong lịch sử");
        return true;
    }

    private boolean removeSource(Document job, String key) {
        String tenant = job.getString("tenantId"), course = job.getString("courseId"), id = job.getString("documentId");
        String managed = "course-versions/v1/" + tenant + "/" + course + "/" + id + "/";
        if (key != null && key.matches(java.util.regex.Pattern.quote(managed) + "vop-[a-f0-9]{64}/source\\.pdf"))
            return objects.removePrefix(key.substring(0, key.length() - "source.pdf".length()));
        String legacy = tenant + "/" + course + "/" + id + "/" + job.getInteger("documentVersion") + ".pdf";
        if (!"PURGE".equals(job.getString("kind")) || !legacy.equals(key))
            throw error(HttpStatus.CONFLICT, "UNSAFE_STORAGE_REFERENCE", "Chỉ dọn khóa nguồn chuẩn của phiên bản");
        objects.remove(key);
        return objects.removePrefix(key + ".processing/") && !objects.exists(key);
    }

    private void release(Document job, String owner, String state, int seconds) {
        mongo.updateFirst(Query.query(Criteria.where("_id").is(job.getString("_id")).and("claimOwner").is(owner)), new Update().set("state", state)
                .set("nextAt", Date.from(Instant.now().plusSeconds(seconds))).unset("claimOwner").unset("claimUntil"), CLEANUP);
    }

    public Map<String, Object> claimVectors() {
        if (!enabled || !vectorReady) throw error(HttpStatus.FORBIDDEN, "FEATURE_DISABLED", "Chưa xác nhận vector cleanup worker");
        String lease = UUID.randomUUID().toString(); Date now = new Date();
        var job = mongo.findAndModify(Query.query(new Criteria().andOperator(Criteria.where("kind").is("PURGE"), Criteria.where("state").is("VECTOR_PENDING"),
                Criteria.where("blobRemoved").is(true), new Criteria().orOperator(Criteria.where("vectorLeaseUntil").exists(false), Criteria.where("vectorLeaseUntil").lte(now)))),
                new Update().set("vectorLeaseHash", hash(lease)).set("vectorLeaseUntil", Date.from(Instant.now().plusSeconds(120))),
                FindAndModifyOptions.options().returnNew(true), Document.class, CLEANUP);
        if (job == null) return Map.of("items", List.of());
        return Map.of("items", List.of(Map.of("jobId", job.getString("_id"), "tenantId", job.getString("tenantId"), "courseId", job.getString("courseId"),
                "documentId", job.getString("documentId"), "documentVersion", job.getInteger("documentVersion"), "leaseToken", lease, "leaseSeconds", 120)));
    }

    private static final String VECTORS = "document_chunk_vectors";

    /** Use the same lease protocol as the internal API, without a loopback HTTP credential. */
    @Scheduled(fixedDelayString = "${document.versions.cleanup-ms:5000}")
    public void sweepVectors() {
        if (!enabled || !vectorReady) return;
        var items = (List<?>) claimVectors().get("items");
        if (items.isEmpty()) return;
        var item = (Map<?, ?>) items.getFirst();
        String id = (String) item.get("jobId"), lease = (String) item.get("leaseToken");
        // A failed or interrupted worker leaves the job reclaimable after lease expiry.
        while (!Thread.currentThread().isInterrupted()) {
            if (deleteVectorBatch(id, lease) == 0) {
                completeVectors(id, lease);
                return;
            }
        }
    }

    private Criteria vectorScope(Document job) {
        return Criteria.where("tenantId").is(job.getString("tenantId")).and("courseId").is(job.getString("courseId"))
                .and("documentId").is(job.getString("documentId")).and("documentVersion").is(job.getInteger("documentVersion"));
    }

    private Query snapshot(Document job) {
        return Query.query(vectorScope(job).and("_id").is(snapshotId(job.getString("tenantId"),
                job.getString("documentId"), job.getInteger("documentVersion")))
                .and("state").is("PURGING").and("cleanupJobId").is(job.getString("_id")));
    }

    private Document leasedJob(String jobId, String lease) {
        if (!enabled || !vectorReady) throw error(HttpStatus.FORBIDDEN, "FEATURE_DISABLED", "Chưa xác nhận vector cleanup worker");
        if (lease == null || !lease.matches("[a-f0-9-]{36}")) throw error(HttpStatus.CONFLICT, "CLEANUP_LEASE_INVALID", "Lease không hợp lệ");
        var job = mongo.findOne(Query.query(Criteria.where("_id").is(jobId).and("kind").is("PURGE")
                .and("vectorLeaseHash").is(hash(lease))), Document.class, CLEANUP);
        if (job == null) throw error(HttpStatus.CONFLICT, "CLEANUP_LEASE_INVALID", "Lease không khớp");
        if ("DONE".equals(job.getString("state"))) return job;
        if (!"VECTOR_PENDING".equals(job.getString("state")) || !Boolean.TRUE.equals(job.getBoolean("blobRemoved"))
                || job.getDate("vectorLeaseUntil") == null || !job.getDate("vectorLeaseUntil").after(new Date()))
            throw error(HttpStatus.CONFLICT, "CLEANUP_LEASE_INVALID", "Lease hết hạn hoặc nguồn chưa dọn");
        if (!mongo.exists(snapshot(job), VERSIONS))
            throw error(HttpStatus.CONFLICT, "VERSION_DATA_INVALID", "Phiên bản không thuộc tác vụ dọn");
        fence(job, null);
        return job;
    }

    /** Both purge paths must hold their own lease in the same transaction as the batch. */
    static long removeBatch(MongoTemplate mongo, Criteria scope, String collection) {
        var batch = Query.query(scope).limit(128);
        batch.fields().include("_id");
        var ids = mongo.find(batch, Document.class, collection).stream().map(row -> row.get("_id")).toList();
        if (ids.isEmpty()) return 0L;
        return mongo.remove(Query.query(scope.and("_id").in(ids)), collection).getDeletedCount();
    }

    long deleteVectorBatch(String jobId, String lease) {
        return transactions.retryTransaction(() -> {
            var job = leasedJob(jobId, lease);
            if ("DONE".equals(job.getString("state"))) return 0L;
            long removed = removeBatch(mongo, vectorScope(job), VECTORS);
            if (removed == 0) return 0L;
            // Write the lease row in this transaction to conflict with concurrent reclamation.
            var guard = Criteria.where("_id").is(jobId).and("vectorLeaseHash").is(hash(lease))
                    .and("vectorLeaseUntil").gt(new Date()).and("state").is("VECTOR_PENDING");
            if (mongo.updateFirst(Query.query(guard), new Update().inc("vectorBatches", 1), CLEANUP).getMatchedCount() != 1)
                throw error(HttpStatus.CONFLICT, "CLEANUP_LEASE_INVALID", "Lease hết hạn");
            return removed;
        });
    }

    public Map<String, Object> completeVectors(String jobId, String lease) {
        return transactions.retryTransaction(() -> {
            var job = leasedJob(jobId, lease);
            if ("DONE".equals(job.getString("state"))) return Map.of("completed", true);
            if (mongo.exists(Query.query(vectorScope(job)), VECTORS))
                throw error(HttpStatus.CONFLICT, "VECTOR_CLEANUP_PENDING", "Phiên bản vẫn còn vector");
            var scope = Criteria.where("tenantId").is(job.getString("tenantId")).and("documentId").is(job.getString("documentId")).and("documentVersion").is(job.getInteger("documentVersion"));
            for (String collection : List.of("ingestion_attempts", "ingestion_jobs", "ingestion_outbox",
                    "extraction_message_attempts", "extraction_publication_intents", "extracted_pages")) mongo.remove(Query.query(scope), collection);
            if (mongo.updateFirst(snapshot(job), new Update().set("state", "PURGED").set("purgedAt", new Date()).unset("storageKey")
                            .unset("checksumSha256").unset("currentAttemptId").unset("activeGeneration"), VERSIONS).getMatchedCount() != 1)
                throw error(HttpStatus.CONFLICT, "VERSION_DATA_INVALID", "Phiên bản không còn ở trạng thái dọn");
            mongo.updateMulti(Query.query(Criteria.where("tenantId").is(job.getString("tenantId")).and("documentId").is(job.getString("documentId"))
                    .and("acceptedVersion").is(job.getInteger("documentVersion"))), new Update().unset("storageKey"), OPERATIONS);
            var active = Criteria.where("_id").is(jobId).and("state").is("VECTOR_PENDING")
                    .and("vectorLeaseHash").is(hash(lease)).and("vectorLeaseUntil").gt(new Date());
            if (mongo.updateFirst(Query.query(active), new Update().set("state", "DONE")
                    .set("finishedAt", new Date()).unset("storageKey"), CLEANUP).getMatchedCount() != 1)
                throw error(HttpStatus.CONFLICT, "CLEANUP_LEASE_INVALID", "Lease hết hạn trước khi hoàn tất");
            return Map.of("completed", true);
        });
    }
}
