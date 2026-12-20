package com.linh.document.services.business;

import static com.linh.document.services.business.DocumentOperationsService.error;
import com.linh.document.services.authorization.PersonalDocumentAuthorizationGateway.Actor;
import com.linh.document.services.storage.IDocumentObjectStore;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.*;
import java.util.function.Supplier;
import java.util.regex.Pattern;
import org.bson.Document;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.aggregation.Aggregation;
import org.springframework.data.mongodb.core.query.*;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

/** Separate owner-private collections; never write private files to course documents/jobs. */
@Service
public class PersonalDocumentService {
    public static final String FILES = "personal_documents", OUTBOX = "personal_ingestion_outbox", CLEANUP = "personal_document_cleanup";
    private final MongoTemplate mongo;
    private final TransactionTemplate transactions;
    private final IDocumentObjectStore objects;
    private final boolean enabled, workerReady;
    private final int maxBytes;
    private com.linh.document.services.storage.StorageQuotaService storageQuota;
    @org.springframework.beans.factory.annotation.Autowired
    public void setStorageQuota(com.linh.document.services.storage.StorageQuotaService storageQuota) { this.storageQuota = storageQuota; }
    public PersonalDocumentService(MongoTemplate mongo, TransactionTemplate transactions, IDocumentObjectStore objects,
            @Value("${document.personal.enabled:false}") boolean enabled,
            @Value("${document.personal.worker-ready:false}") boolean workerReady,
            @Value("${MAX_UPLOAD_BYTES:10485760}") int maxBytes) {
        this.mongo = mongo; this.transactions = transactions; this.objects = objects;
        this.enabled = enabled; this.workerReady = workerReady;
        this.maxBytes = Math.min(maxBytes, 20 * 1024 * 1024);
        if (enabled && maxBytes < 5) throw new IllegalArgumentException("Invalid private PDF size limit");
    }
    public void requireEnabled() {
        if (!enabled) throw error(HttpStatus.FORBIDDEN, "FEATURE_DISABLED", "Thư viện cá nhân đang đóng");
    }
    public boolean workerReady() { return enabled && workerReady; }
    public int maxBytes() { return maxBytes; }
    @jakarta.annotation.PostConstruct public void readiness() {
        if (enabled && mongo.indexOps(FILES).getIndexInfo().stream().noneMatch(i -> "personal_upload_key".equals(i.getName()) && i.isUnique()))
            throw new IllegalStateException("Apply personal library indexes before enabling");
    }
    public static String hash(byte[] bytes) {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes)); }
        catch (java.security.NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
    }
    public static String prefix(Actor actor, String id) {
        return "personal/v1/" + actor.tenantId() + "/" + actor.userId() + "/" + id + "/";
    }
    private Criteria owner(Actor actor) {
        return Criteria.where("tenantId").is(actor.tenantId()).and("ownerUserId").is(actor.userId());
    }
    public Document find(Actor actor, String id, boolean includeDeleted) {
        requireEnabled();
        if (id == null || !id.matches("[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}"))
            throw error(HttpStatus.NOT_FOUND, "RESOURCE_NOT_FOUND", "Không tìm thấy tài liệu cá nhân");
        Criteria criteria = owner(actor).and("_id").is(id);
        if (!includeDeleted) criteria.and("deletedAt").is(null);
        var row = mongo.findOne(Query.query(criteria), Document.class, FILES);
        if (row == null) throw error(HttpStatus.NOT_FOUND, "RESOURCE_NOT_FOUND", "Không tìm thấy tài liệu cá nhân");
        return row;
    }
    public Map<String, Object> upload(Actor actor, String key, String name, String courseId, byte[] bytes) {
        requireEnabled();
        if (key == null || !key.matches("[A-Za-z0-9._:-]{1,128}") || name == null || name.isBlank() || name.length() > 512
                || name.chars().anyMatch(Character::isISOControl) || bytes.length < 5 || bytes.length > maxBytes)
            throw error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Cần khóa upload và tệp trong giới hạn");
        if (courseId != null && !courseId.matches("[a-f0-9]{24}")) throw error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Nhãn môn học không hợp lệ");
        String filename = name.replace('\\', '/'); filename = filename.substring(filename.lastIndexOf('/') + 1);
        if (filename.isBlank()) throw error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Tên tệp không hợp lệ");
        var format = PersonalDocumentFormat.detect(filename, bytes);
        String checksum = hash(bytes), claim = UUID.randomUUID().toString();
        Document row = null;
        for (int retry = 0; retry < 5 && row == null; retry++) {
            var existing = mongo.findOne(Query.query(owner(actor).and("idempotencyKey").is(key)), Document.class, FILES);
            if (existing == null) {
                String id = UUID.randomUUID().toString(); Date now = new Date();
                var reserved = new Document("_id", id).append("tenantId", actor.tenantId()).append("ownerUserId", actor.userId())
                        .append("accessScope", "PERSONAL").append("courseId", courseId).append("idempotencyKey", key)
                        .append("fileName", filename).append("byteSize", bytes.length).append("checksum", checksum)
                        .append("format", format.name()).append("contentType", format.mediaType)
                        .append("storageKey", prefix(actor, id) + "source" + format.extension).append("attemptId", UUID.randomUUID().toString())
                        .append("jobId", "personal-ingest-" + id + "-v1").append("status", "UPLOADING").append("stage", "uploading")
                        .append("createdAt", now).append("updatedAt", now).append("uploadClaim", claim)
                        .append("uploadLeaseUntil", Date.from(Instant.now().plusSeconds(120)));
                try { row = mongo.insert(reserved, FILES); }
                catch (org.springframework.dao.DuplicateKeyException race) { continue; }
            } else {
                if (existing.get("deletedAt") != null) throw error(HttpStatus.CONFLICT, "IDEMPOTENCY_KEY_RETIRED", "Tài liệu đã xóa; dùng khóa mới");
                if (!checksum.equals(existing.getString("checksum")) || !Objects.equals(courseId, existing.get("courseId")))
                    throw error(HttpStatus.CONFLICT, "IDEMPOTENCY_CONFLICT", "Khóa upload đã thuộc nội dung hoặc nhãn môn khác");
                if (!Set.of("UPLOADING", "FAILED_UPLOAD").contains(existing.getString("status"))) {
                    if (storageQuota != null) storageQuota.commit(actor.tenantId(), "personal", existing.getString("_id"));
                    return metadata(existing);
                }
                var retryable = new Criteria().orOperator(Criteria.where("status").is("FAILED_UPLOAD"),
                        new Criteria().andOperator(Criteria.where("status").is("UPLOADING"), Criteria.where("uploadLeaseUntil").lte(new Date())));
                var reservation = Query.query(owner(actor).and("_id").is(existing.getString("_id")).and("deletedAt").is(null).andOperator(retryable));
                var updated = mongo.findAndModify(reservation,
                        new Update().set("status", "UPLOADING").set("stage", "uploading").set("uploadClaim", claim)
                                .set("uploadLeaseUntil", Date.from(Instant.now().plusSeconds(120))).unset("failureCode"),
                        org.springframework.data.mongodb.core.FindAndModifyOptions.options().returnNew(true), Document.class, FILES);
                if (updated == null) throw error(HttpStatus.CONFLICT, "UPLOAD_IN_PROGRESS", "Lượt upload đang được xử lý; thử lại cùng khóa");
                row = updated;
            }
        }
        if (row == null) throw error(HttpStatus.CONFLICT, "UPLOAD_IN_PROGRESS", "Thử lại cùng khóa upload");
        String id = row.getString("_id");
        try { if (storageQuota != null) storageQuota.reserve(actor.tenantId(), "personal", id, bytes.length); }
        catch (RuntimeException quotaFailure) {
            mongo.updateFirst(Query.query(owner(actor).and("_id").is(id).and("deletedAt").is(null).and("uploadClaim").is(claim)),
                    new Update().set("status", "FAILED_UPLOAD").set("stage", "upload_failed").set("failureCode", "STORAGE_RESERVATION_FAILED")
                            .unset("uploadClaim").unset("uploadLeaseUntil"), FILES);
            throw quotaFailure;
        }
        try { objects.putTyped(row.getString("storageKey"), bytes, format.mediaType); }
        catch (RuntimeException failure) {
            mongo.updateFirst(Query.query(owner(actor).and("_id").is(id).and("deletedAt").is(null).and("uploadClaim").is(claim)),
                    new Update().set("status", "FAILED_UPLOAD").set("stage", "upload_failed").set("failureCode", "UPLOAD_FAILED")
                            .unset("uploadClaim").unset("uploadLeaseUntil").set("updatedAt", new Date()), FILES);
            throw error(HttpStatus.SERVICE_UNAVAILABLE, "DOCUMENT_STORAGE_UNAVAILABLE", "Chưa lưu được tệp; có thể thử lại cùng khóa");
        }
        try {
            transaction(() -> {
                var changed = mongo.updateFirst(Query.query(owner(actor).and("_id").is(id).and("deletedAt").is(null).and("uploadClaim").is(claim)),
                        new Update().set("status", "UPLOADED").set("stage", "dispatch_pending").set("uploadedAt", new Date())
                                .set("updatedAt", new Date()).unset("uploadClaim").unset("uploadLeaseUntil"), FILES);
                if (changed.getModifiedCount() != 1) throw error(HttpStatus.CONFLICT, "UPLOAD_CONFLICT", "Lượt upload không còn hiệu lực");
                var current = find(actor, id, false);
                mongo.insert(new Document("_id", id).append("tenantId", actor.tenantId()).append("ownerUserId", actor.userId())
                        .append("attemptId", current.getString("attemptId")).append("jobId", current.getString("jobId"))
                        .append("status", "PENDING").append("nextAt", new Date()).append("failures", 0), OUTBOX);
                return true;
            });
        } catch (RuntimeException uncertain) {
            // Never delete an object after an uncertain Mongo commit; the durable reservation owns it.
            var observed = find(actor, id, true);
            if (observed.get("deletedAt") != null) {
                transaction(() -> {
                    mongo.updateFirst(Query.query(owner(actor).and("_id").is(id).and("deletedAt").ne(null)), new Update().set("status", "DELETING"), FILES);
                    mongo.upsert(Query.query(Criteria.where("_id").is(id)), new Update().set("tenantId", actor.tenantId()).set("ownerUserId", actor.userId())
                            .set("status", "PENDING").set("nextAt", new Date()).set("failures", 0).unset("claimOwner").unset("claimUntil"), CLEANUP);
                    return true;
                });
                throw uncertain;
            }
            if (Set.of("UPLOADING", "FAILED_UPLOAD").contains(observed.getString("status"))) throw uncertain;
        }
        if (storageQuota != null) storageQuota.commit(actor.tenantId(), "personal", id);
        return metadata(find(actor, id, false));
    }
    public void releaseStorage(Actor actor, String id) {
        if (storageQuota != null) storageQuota.release(actor.tenantId(), "personal", id);
    }
    public Map<String, Object> list(Actor actor, String q, String courseId, String status, int page, int size) {
        requireEnabled();
        if (q.length() > 100 || page < 1 || page > 10000 || size < 1 || size > 100 || (courseId != null && !courseId.matches("[a-f0-9]{24}")))
            throw error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Bộ lọc không hợp lệ");
        Criteria c = owner(actor).and("deletedAt").is(null);
        if (courseId != null) c.and("courseId").is(courseId);
        if (!q.isBlank()) c.and("fileName").regex(Pattern.quote(q.strip()), "i");
        if (status != null) c.and("status").in(switch (status) {
            case "pending" -> List.of("UPLOADING", "UPLOADED", "QUEUED"); case "processing" -> List.of("PROCESSING");
            case "completed" -> List.of("COMPLETED"); case "failed" -> List.of("FAILED", "FAILED_UPLOAD");
            default -> throw error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Trạng thái không hợp lệ");
        });
        var result = mongo.aggregate(Aggregation.newAggregation(ctx -> new Document("$match", c.getCriteriaObject()),
            ctx -> new Document("$sort", new Document("createdAt", -1).append("_id", -1)),
            ctx -> new Document("$facet", new Document("items", List.of(new Document("$skip", (long) (page - 1) * size), new Document("$limit", size)))
                .append("counts", List.of(new Document("$count", "total"))))), FILES, Document.class).getUniqueMappedResult();
        var counts = result == null ? List.<Document>of() : result.getList("counts", Document.class);
        long total = counts.isEmpty() ? 0 : ((Number) counts.get(0).get("total")).longValue(), pages = (total + size - 1) / size;
        return Map.of("items", result == null ? List.of() : result.getList("items", Document.class).stream().map(PersonalDocumentService::metadata).toList(),
                "total", total, "totalPages", pages, "page", page, "pageSize", size, "hasNextPage", page < pages, "hasPreviousPage", total > 0 && page > 1);
    }
    public static Map<String, Object> metadata(Document row) {
        var view = new LinkedHashMap<String, Object>(); view.put("id", row.getString("_id")); view.put("accessScope", "PERSONAL");
        for (String key : List.of("tenantId", "courseId", "fileName", "byteSize", "pageCount", "chunkCount", "format", "contentType")) view.put(key, row.get(key));
        view.put("name", row.get("fileName")); view.put("status", row.getString("status"));
        view.put("uiStatus", "FAILED_UPLOAD".equals(row.getString("status")) ? "failed" : DocumentOperationsService.uiStatus(row.getString("status")));
        for (String key : List.of("createdAt", "uploadedAt", "updatedAt")) view.put(key, time(row.get(key)));
        view.put("error", "FAILED_UPLOAD".equals(row.getString("status")) ? Map.of("reasonCode", "UPLOAD_FAILED", "message", "Tệp chưa được lưu; có thể thử lại cùng khóa upload")
                : "FAILED".equals(row.getString("status")) ? Map.of("reasonCode", DocumentOperationsService.safeFailure(row.getString("failureCode")),
                    "message", "Chưa xử lý được tài liệu cá nhân; kiểm tra nguồn hoặc tải lại bằng khóa mới") : null);
        return view;
    }
    public Map<String, Object> processing(Actor actor, String id) {
        var row = find(actor, id, false); var view = new LinkedHashMap<String, Object>(); view.put("document", metadata(row));
        view.put("stage", row.get("stage")); view.put("progress", null); view.put("processingAvailable", workerReady());
        view.put("reasonCode", !workerReady() && "UPLOADED".equals(row.getString("status")) ? "WORKER_NOT_READY" : null);
        view.put("pollAfterSeconds", Set.of("COMPLETED", "FAILED", "FAILED_UPLOAD").contains(row.getString("status")) || (!workerReady() && "UPLOADED".equals(row.getString("status"))) ? 0 : 5);
        for (String key : List.of("queuedAt", "startedAt", "heartbeatAt", "finishedAt", "leaseUntil")) view.put(key, time(row.get(key)));
        view.put("leaseExpired", "PROCESSING".equals(row.getString("status")) && row.get("leaseUntil") instanceof Date until && !until.after(new Date()));
        var dispatch = mongo.findOne(Query.query(owner(actor).and("_id").is(id)), Document.class, OUTBOX);
        view.put("dispatch", dispatch == null ? null : Map.of("status", dispatch.getString("status"), "failures", dispatch.getInteger("failures", 0)));
        return view;
    }
    public byte[] content(Actor actor, String id) {
        var row = find(actor, id, false);
        if (Set.of("UPLOADING", "FAILED_UPLOAD").contains(row.getString("status"))) throw error(HttpStatus.CONFLICT, "SOURCE_NOT_READY", "Tệp chưa lưu hoàn tất");
        byte[] bytes = objects.read(row.getString("storageKey"), maxBytes);
        if (!hash(bytes).equals(row.getString("checksum"))) throw error(HttpStatus.SERVICE_UNAVAILABLE, "DOCUMENT_STORAGE_UNAVAILABLE", "Tệp gốc không khớp dữ liệu đã lưu");
        find(actor, id, false); return bytes;
    }
    public Map<String, Object> delete(Actor actor, String id) {
        transaction(() -> {
            var row = find(actor, id, true);
            if (row.get("deletedAt") != null) return true;
            long after = System.currentTimeMillis();
            for (String key : List.of("uploadLeaseUntil", "leaseUntil")) if (row.get(key) instanceof Date until) after = Math.max(after, until.getTime() + 5000);
            mongo.updateFirst(Query.query(owner(actor).and("_id").is(id).and("deletedAt").is(null)), new Update().set("deletedAt", new Date())
                    .set("status", "DELETING").set("stage", "cancelled").set("updatedAt", new Date()).unset("leaseHash").unset("uploadClaim"), FILES);
            mongo.updateFirst(Query.query(owner(actor).and("_id").is(id)), new Update().set("status", "CANCELLED"), OUTBOX);
            mongo.insert(new Document("_id", id).append("tenantId", actor.tenantId()).append("ownerUserId", actor.userId())
                    .append("status", "PENDING").append("nextAt", new Date(after)).append("failures", 0), CLEANUP);
            return true;
        });
        return deletion(actor, id);
    }
    public Map<String, Object> deletion(Actor actor, String id) {
        var row = find(actor, id, true);
        if (row.get("deletedAt") == null) throw error(HttpStatus.NOT_FOUND, "RESOURCE_NOT_FOUND", "Chưa có yêu cầu xóa");
        var cleanup = mongo.findOne(Query.query(owner(actor).and("_id").is(id)), Document.class, CLEANUP);
        var view = new LinkedHashMap<String, Object>();
        view.put("id", id); view.put("status", row.getString("status")); view.put("cleanupPending", !"DELETED".equals(row.getString("status")));
        view.put("deletedAt", time(row.get("deletedAt")));
        var cleanupView = new LinkedHashMap<String, Object>();
        if (cleanup != null) {
            cleanupView.put("status", cleanup.getString("status")); cleanupView.put("failures", cleanup.getInteger("failures", 0));
            cleanupView.put("nextRetryAt", "PENDING".equals(cleanup.getString("status")) ? time(cleanup.get("nextAt")) : null);
        }
        view.put("cleanup", cleanup == null ? null : cleanupView); return view;
    }
    public static Object time(Object date) { return date instanceof Date value ? value.toInstant().toString() : null; }
    public <T> T transaction(Supplier<T> work) {
        for (int retry = 0; retry < 5; retry++) {
            try { return transactions.execute(status -> work.get()); }
            catch (RuntimeException e) {
                boolean transientError = false;
                for (Throwable cause = e; cause != null; cause = cause.getCause())
                    if (cause instanceof com.mongodb.MongoException m && m.hasErrorLabel("TransientTransactionError")) transientError = true;
                if (e instanceof com.linh.document.exception.DocumentException) throw e;
                if (!transientError || retry == 4) throw error(HttpStatus.SERVICE_UNAVAILABLE, "DEPENDENCY_UNAVAILABLE", "Chưa lưu được trạng thái thư viện cá nhân");
            }
        }
        throw new IllegalStateException("Unreachable transaction retry");
    }
}
