package com.linh.document.services.business;

import static com.linh.document.services.business.DocumentOperationsService.error;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.*;
import org.bson.Document;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.FindAndModifyOptions;
import org.springframework.data.mongodb.core.query.*;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import com.linh.document.services.storage.IDocumentObjectStore;

/** Trusted worker adapter only; it does not implement the absent PDF/vector consumer. */
@Service
public class IngestionLifecycleService {
    private final MongoTemplate mongo;
    private final TransactionTemplate transactions;
    private final DocumentOperationsService operations;
    private final IDocumentObjectStore objects;
    private final boolean notificationsEnabled;
    public IngestionLifecycleService(MongoTemplate mongo, TransactionTemplate transactions, DocumentOperationsService operations, IDocumentObjectStore objects) {
        this(mongo, transactions, operations, objects, false);
    }
    @Autowired
    public IngestionLifecycleService(MongoTemplate mongo, TransactionTemplate transactions, DocumentOperationsService operations, IDocumentObjectStore objects,
            @Value("${document.notifications.events-enabled:false}") boolean notificationsEnabled) {
        this.mongo = mongo; this.transactions = transactions; this.operations = operations; this.objects = objects;
        this.notificationsEnabled = notificationsEnabled;
    }

    /**
     * Claims one verified legacy attempt; D03 execution uses the extraction reservation ledger.
     * @param jobId canonical logical job identifier
     * @param expectedAttempt expected legacy attempt or null before its first claim
     * @return claimed attempt and private worker lease data
     */
    public Map<String, Object> claim(String jobId, String expectedAttempt) {
        return operations.retryTransaction(() -> {
            var job = mongo.findById(jobId, Document.class, "ingestion_jobs");
            if (job == null) throw error(HttpStatus.NOT_FOUND, "RESOURCE_NOT_FOUND", "Job không tồn tại");
            String tenant = job.getString("tenantId"), documentId = job.getString("documentId");
            var document = mongo.findOne(Query.query(Criteria.where("_id").is(documentId).and("tenantId").is(tenant)), Document.class, "documents");
            if (document == null || !Objects.equals(document.get("documentVersion"), job.get("documentVersion")))
                throw error(HttpStatus.CONFLICT, "PROCESSING_CONFLICT", "Phiên bản job không còn hiện hành");
            var authority = new com.linh.document.repository.IngestionAuthorityRepository(mongo).guard(
                    tenant, documentId, job.getInteger("documentVersion"), jobId);
            if (authority != com.linh.document.repository.IngestionAuthorityRepository.Authority.VERIFIED_LEGACY) {
                throw error(HttpStatus.CONFLICT, "PROCESSING_CONFLICT", "Job không thuộc quyền claim legacy đã xác minh");
            }
            String attemptId = document.getString("currentAttemptId");
            if (attemptId == null) {
                if (!"QUEUED".equals(document.getString("status")) || expectedAttempt != null)
                    throw error(HttpStatus.CONFLICT, "PROCESSING_CONFLICT", "Job không sẵn sàng");
                attemptId = UUID.randomUUID().toString();
                mongo.insert(new Document("_id", attemptId).append("tenantId", tenant).append("documentId", documentId)
                        .append("documentVersion", job.get("documentVersion")).append("jobId", jobId)
                        .append("courseId", document.getString("courseId"))
                        .append("status", "QUEUED").append("manual", false).append("createdAt", new Date())
                        .append("queuedAt", document.get("updatedAt") instanceof Date queued ? queued : document.get("createdAt")), "ingestion_attempts");
                var changed = mongo.updateFirst(Query.query(Criteria.where("_id").is(documentId).and("currentAttemptId").is(null).and("status").is("QUEUED")),
                        new Update().set("currentAttemptId", attemptId), "documents");
                if (changed.getModifiedCount() != 1) throw error(HttpStatus.CONFLICT, "PROCESSING_CONFLICT", "Job đã được claim");
            }
            if (expectedAttempt != null && !expectedAttempt.equals(attemptId)) throw error(HttpStatus.CONFLICT, "PROCESSING_CONFLICT", "Attempt cũ không được claim");
            String lease = UUID.randomUUID().toString();
            Date now = new Date();
            var attempt = mongo.findAndModify(Query.query(Criteria.where("_id").is(attemptId).and("tenantId").is(tenant)
                    .and("jobId").is(jobId).and("documentId").is(documentId)
                    .and("documentVersion").is(job.get("documentVersion")).and("courseId").is(document.get("courseId"))
                    .and("status").in("QUEUED", "RETRY_PENDING")),
                    new Update().set("status", "PROCESSING").set("stage", "processing").set("startedAt", now).set("heartbeatAt", now)
                            .set("leaseUntil", Date.from(Instant.now().plusSeconds(60))).set("leaseHash", hash(lease)),
                    FindAndModifyOptions.options().returnNew(true), Document.class, "ingestion_attempts");
            if (attempt == null) throw error(HttpStatus.CONFLICT, "PROCESSING_CONFLICT", "Job đã được claim hoặc kết thúc");
            var pending = Query.query(documentFor(attempt).and("status").in("QUEUED", "RETRY_PENDING"));
            var pendingJob = Query.query(Criteria.where("_id").is(jobId).and("tenantId").is(tenant)
                    .and("documentId").is(documentId).and("documentVersion").is(job.get("documentVersion"))
                    .and("currentAttemptId").is(job.get("currentAttemptId")).and("status").in("QUEUED", "RETRY_PENDING"));
            if (!Objects.equals(job.get("currentAttemptId"), document.get("currentAttemptId"))
                    || mongo.updateFirst(pending, new Update().set("status", "PROCESSING").set("updatedAt", now),
                            "documents").getMatchedCount() != 1
                    || mongo.updateFirst(pendingJob, new Update().set("status", "PROCESSING")
                            .set("currentAttemptId", attemptId), "ingestion_jobs").getMatchedCount() != 1) {
                throw error(HttpStatus.CONFLICT, "PROCESSING_CONFLICT", "Tài liệu hoặc job không còn chờ xử lý");
            }
            var result = new LinkedHashMap<>(DocumentOperationsService.attemptView(attempt));
            result.put("leaseToken", lease); result.put("leaseSeconds", 60);
            result.put("storageKey", document.getString("storageKey")); // worker-only private source; never browser DTO
            result.put("generation", attemptId);
            result.put("artifactManifestKey", document.getString("storageKey") + ".processing/" + attemptId + "/manifest.json");
            return result;
        });
    }

    /**
     * Records a legacy worker event under the current lease.
     * @param jobId canonical job identity
     * @param attemptId claimed attempt identity
     * @param lease opaque worker lease token
     * @param type event type
     * @param pages extracted page count when supplied
     * @param chunks chunk count when supplied
     * @param failure safe failure code when supplied
     * @param artifactsCommitted whether the worker reports durable artifacts
     * @param generation attempt generation identity
     * @return accepted event projection
     */
    public Map<String, Object> event(String jobId, String attemptId, String lease, String type,
            Integer pages, Integer chunks, String failure, boolean artifactsCommitted, String generation) {
        return event(jobId, attemptId, lease, type, pages, chunks, failure, artifactsCommitted, generation, null);
    }

    /**
     * Records an event with an optional safe excerpt.
     * @param jobId canonical job identity
     * @param attemptId claimed attempt identity
     * @param lease opaque worker lease token
     * @param type event type
     * @param pages extracted page count when supplied
     * @param chunks chunk count when supplied
     * @param failure safe failure code when supplied
     * @param artifactsCommitted whether the worker reports durable artifacts
     * @param generation attempt generation identity
     * @param excerpt bounded safe completion excerpt
     * @return accepted event projection
     */
    public Map<String, Object> event(String jobId, String attemptId, String lease, String type,
            Integer pages, Integer chunks, String failure, boolean artifactsCommitted, String generation, String excerpt) {
        return event(jobId, attemptId, lease, type, pages, chunks, failure, artifactsCommitted, generation, excerpt, null);
    }

    /**
     * Records heartbeat or terminal lifecycle state after validating authority and artifacts.
     * @param jobId canonical job identity
     * @param attemptId claimed attempt identity
     * @param lease opaque worker lease token
     * @param type event type
     * @param pages extracted page count when supplied
     * @param chunks chunk count when supplied
     * @param failure safe failure code when supplied
     * @param artifactsCommitted whether the worker reports durable artifacts
     * @param generation attempt generation identity
     * @param excerpt bounded safe completion excerpt
     * @param stage worker stage for a heartbeat
     * @return accepted event projection
     */
    public Map<String, Object> event(String jobId, String attemptId, String lease, String type,
            Integer pages, Integer chunks, String failure, boolean artifactsCommitted, String generation, String excerpt, String stage) {
        var stages = List.of("processing", "extracting", "chunking", "embedding", "indexing");
        if (stage != null && (!"HEARTBEAT".equals(type) || !stages.contains(stage)))
            throw error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Stage chỉ dành cho heartbeat hợp lệ");
        if (excerpt != null && (excerpt.length() > 4000 || !"COMPLETED".equals(type)))
            throw error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Excerpt chỉ dành cho kết quả đã hoàn tất, tối đa 4000 ký tự");
        if (!Set.of("HEARTBEAT", "COMPLETED", "FAILED").contains(type) || lease == null || lease.length() > 128)
            throw error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Sự kiện không hợp lệ");
        if ("COMPLETED".equals(type) && (!artifactsCommitted || !attemptId.equals(generation) || pages == null || pages < 1 || chunks == null || chunks < 0))
            throw error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Cần generation và artifacts hoàn tất thực tế");
        var recorded = mongo.findOne(Query.query(Criteria.where("_id").is(attemptId).and("jobId").is(jobId)), Document.class, "ingestion_attempts");
        if (recorded == null) throw error(HttpStatus.CONFLICT, "PROCESSING_CONFLICT", "Attempt không tồn tại");
        String digest = hash(String.join("|", type, Objects.toString(pages), Objects.toString(chunks),
                Objects.toString(failure), Boolean.toString(artifactsCommitted), Objects.toString(generation), Objects.toString(excerpt)));
        var current = mongo.findOne(Query.query(documentFor(recorded).and("status").is(recorded.get("status"))),
                Document.class, "documents");
        if (current == null) throw error(HttpStatus.CONFLICT, "PROCESSING_CONFLICT", "Attempt cũ không được ghi đè");
        if (type.equals(recorded.getString("status")) && hash(lease).equals(recorded.getString("terminalLeaseHash")) && digest.equals(recorded.getString("terminalEventHash")))
            return Map.of("accepted", true, "attemptId", attemptId, "status", type);
        if ("COMPLETED".equals(type) && !objects.exists(current.getString("storageKey") + ".processing/" + attemptId + "/manifest.json"))
            throw error(HttpStatus.CONFLICT, "ARTIFACTS_NOT_COMMITTED", "Chưa có manifest xử lý thực tế");
        return operations.retryTransaction(() -> {
            Date now = new Date();
            var attempt = mongo.findOne(Query.query(Criteria.where("_id").is(attemptId).and("jobId").is(jobId)
                    .and("status").is("PROCESSING").and("leaseUntil").gt(now).and("leaseHash").is(hash(lease))), Document.class, "ingestion_attempts");
            if (attempt == null) throw error(HttpStatus.CONFLICT, "PROCESSING_CONFLICT", "Lease đã hết hạn hoặc attempt cũ");
            var authority = new com.linh.document.repository.IngestionAuthorityRepository(mongo).guard(
                    attempt.getString("tenantId"), attempt.getString("documentId"), attempt.getInteger("documentVersion"), jobId);
            if (authority != com.linh.document.repository.IngestionAuthorityRepository.Authority.VERIFIED_LEGACY
                    && !(authority == com.linh.document.repository.IngestionAuthorityRepository.Authority.D03
                            && "COMPLETED".equals(type))) {
                throw error(HttpStatus.CONFLICT, "PROCESSING_CONFLICT", "Job không thuộc quyền lifecycle đã xác minh");
            }
            var processing = Query.query(documentFor(attempt).and("status").is("PROCESSING"));
            var document = mongo.findOne(processing, Document.class, "documents");
            if (document == null)
                throw error(HttpStatus.CONFLICT, "PROCESSING_CONFLICT", "Attempt không còn hiện hành");
            var update = new Update().set("heartbeatAt", now);
            if ("HEARTBEAT".equals(type)) {
                if (stage != null) {
                    if (stages.indexOf(stage) < stages.indexOf(attempt.getString("stage")))
                        throw error(HttpStatus.CONFLICT, "PROCESSING_CONFLICT", "Stage cũ không được ghi đè tiến độ hiện tại");
                    update.set("stage", stage);
                }
                update.set("leaseUntil", Date.from(Instant.now().plusSeconds(60)));
            } else {
                update.set("status", type).set("stage", type.toLowerCase(Locale.ROOT)).set("finishedAt", now)
                        .set("terminalLeaseHash", hash(lease)).set("terminalEventHash", digest).unset("leaseHash").unset("leaseUntil");
                if ("FAILED".equals(type)) update.set("failureCode", DocumentOperationsService.safeFailure(failure));
                else update.set("pageCount", pages).set("chunkCount", chunks).unset("failureCode");
            }
            var claimed = mongo.updateFirst(Query.query(Criteria.where("_id").is(attemptId).and("leaseHash").is(hash(lease))
                    .and("status").is("PROCESSING").and("leaseUntil").gt(now)), update, "ingestion_attempts");
            if (claimed.getModifiedCount() != 1) throw error(HttpStatus.CONFLICT, "PROCESSING_CONFLICT", "Lease đã thay đổi");
            if (!"HEARTBEAT".equals(type)) {
                if (notificationsEnabled) NotificationOutbox.record(mongo, document, attemptId, type);
                var record = new Update().set("status", type).set("updatedAt", now).set("finishedAt", now);
                if ("COMPLETED".equals(type)) record.set("pageCount", pages).set("chunkCount", chunks).set("activeGeneration", generation)
                        .set("artifactExcerpt", excerpt).unset("failureCode");
                else record.set("failureCode", DocumentOperationsService.safeFailure(failure));
                var processingJob = Query.query(Criteria.where("_id").is(jobId).and("currentAttemptId").is(attemptId)
                        .and("tenantId").is(attempt.get("tenantId")).and("documentId").is(attempt.get("documentId"))
                        .and("documentVersion").is(attempt.get("documentVersion")).and("status").is("PROCESSING"));
                if (mongo.updateFirst(processing, record, "documents").getMatchedCount() != 1
                        || mongo.updateFirst(processingJob, new Update().set("status", type).set("updatedAt", now),
                                "ingestion_jobs").getMatchedCount() != 1) {
                    throw error(HttpStatus.CONFLICT, "PROCESSING_CONFLICT", "Tài liệu hoặc job đã thay đổi");
                }
            }
            return Map.of("accepted", true, "attemptId", attemptId, "event", type, "status", "HEARTBEAT".equals(type) ? "PROCESSING" : type);
        });
    }

    /** Expires only attempts whose durable authority is verified legacy. */
    public void expireLeases() {
        for (var attempt : mongo.find(Query.query(Criteria.where("status").is("PROCESSING").and("leaseUntil").lte(new Date())).limit(100), Document.class, "ingestion_attempts")) {
            transactions.executeWithoutResult(status -> {
                var authority = new com.linh.document.repository.IngestionAuthorityRepository(mongo).guard(
                        attempt.getString("tenantId"), attempt.getString("documentId"), attempt.getInteger("documentVersion"),
                        attempt.getString("jobId"));
                if (authority != com.linh.document.repository.IngestionAuthorityRepository.Authority.VERIFIED_LEGACY) {
                    status.setRollbackOnly();
                    return;
                }
                var expired = mongo.updateFirst(Query.query(Criteria.where("_id").is(attempt.getString("_id")).and("status").is("PROCESSING").and("leaseUntil").lte(new Date())),
                        new Update().set("status", "FAILED").set("finishedAt", new Date()).set("stage", "lease_expired")
                                .set("failureCode", "WORKER_LEASE_EXPIRED").unset("leaseHash").unset("leaseUntil"), "ingestion_attempts");
                if (expired.getModifiedCount() == 1) {
                    if (notificationsEnabled) {
                        var parent = mongo.findOne(Query.query(Criteria.where("_id").is(attempt.getString("documentId"))
                                .and("tenantId").is(attempt.getString("tenantId")).and("currentAttemptId").is(attempt.getString("_id"))
                                .and("status").is("PROCESSING")), Document.class, "documents");
                        if (parent != null) NotificationOutbox.record(mongo, parent, attempt.getString("_id"), "FAILED");
                    }
                    mongo.updateFirst(Query.query(Criteria.where("_id").is(attempt.getString("documentId")).and("tenantId").is(attempt.getString("tenantId"))
                            .and("currentAttemptId").is(attempt.getString("_id")).and("status").is("PROCESSING")),
                            new Update().set("status", "FAILED").set("failureCode", "WORKER_LEASE_EXPIRED")
                                    .set("finishedAt", new Date()).set("updatedAt", new Date()), "documents");
                    mongo.updateFirst(Query.query(Criteria.where("_id").is(attempt.getString("jobId")).and("currentAttemptId").is(attempt.getString("_id"))),
                            new Update().set("status", "FAILED").set("updatedAt", new Date()), "ingestion_jobs");
                }
            });
        }
    }

    private static Criteria documentFor(Document attempt) {
        return Criteria.where("_id").is(attempt.get("documentId")).and("tenantId").is(attempt.get("tenantId"))
                .and("courseId").is(attempt.get("courseId")).and("documentVersion").is(attempt.get("documentVersion"))
                .and("currentAttemptId").is(attempt.get("_id"));
    }

    private static String hash(String value) {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8))); }
        catch (java.security.NoSuchAlgorithmException error) { throw new IllegalStateException(error); }
    }
}
