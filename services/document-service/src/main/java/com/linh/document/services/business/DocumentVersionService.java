package com.linh.document.services.business;

import static com.linh.document.services.business.DocumentOperationsService.error;
import com.linh.document.services.storage.IDocumentObjectStore;
import com.linh.document.utils.IngestionJobIds;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.*;
import org.bson.Document;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.Sort;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.*;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

/** Stable course document identity, immutable retired sources and monotonic content revisions. */
@Service
public class DocumentVersionService {
    public static final String VERSIONS = "document_versions", OPERATIONS = "document_version_operations", CLEANUP = "document_version_cleanup";
    private final MongoTemplate mongo;
    private final DocumentOperationsService operations;
    private final IDocumentObjectStore objects;
    private final boolean enabled, workerReady, searchReady;
    private final long maxBytes;

    public DocumentVersionService(MongoTemplate mongo, DocumentOperationsService operations, IDocumentObjectStore objects,
            @Value("${document.versions.enabled:false}") boolean enabled,
            @Value("${document.operations.worker-v2-ready:false}") boolean workerReady,
            @Value("${document.versions.search-fence-ready:false}") boolean searchReady,
            @Value("${document.versions.max-bytes:10485760}") long maxBytes) {
        this.mongo = mongo; this.operations = operations; this.objects = objects;
        this.enabled = enabled; this.workerReady = workerReady; this.searchReady = searchReady; this.maxBytes = maxBytes;
        if (maxBytes < 1 || maxBytes > 104857600) throw new IllegalArgumentException("Invalid version upload limit");
    }

    public void requireEnabled(boolean mutation) {
        operations.requireEnabled();
        if (!enabled || mutation && (!workerReady || !searchReady))
            throw error(HttpStatus.FORBIDDEN, "FEATURE_DISABLED", "Chưa xác nhận worker và hàng rào phiên bản cho tìm kiếm");
    }

    public Document root(String tenant, String course, String id) {
        if (tenant == null || !tenant.matches("[a-f0-9]{24}") || course == null || !course.matches("[a-f0-9]{24}")
                || id == null || !id.matches("[A-Za-z0-9_-]{1,128}")) throw error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Scope tài liệu không hợp lệ");
        var row = operations.document(tenant, course, id);
        if (row.get("accessScope") != null && !"COURSE".equals(row.getString("accessScope")))
            throw error(HttpStatus.NOT_FOUND, "RESOURCE_NOT_FOUND", "Không tìm thấy tài liệu môn học");
        number(row);
        return row;
    }

    static int number(Document row) {
        var value = row.get("documentVersion");
        if (!(value instanceof Number n) || n.doubleValue() != n.intValue() || n.intValue() < 1)
            throw error(HttpStatus.SERVICE_UNAVAILABLE, "VERSION_DATA_INVALID", "Phiên bản tài liệu không hợp lệ");
        return n.intValue();
    }

    static String snapshotId(String tenant, String id, int version) { return tenant + ":" + id + ":" + version; }
    static String hash(String value) { return hash(value.getBytes(StandardCharsets.UTF_8)); }
    static String hash(byte[] value) {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value)); }
        catch (java.security.NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
    }

    public Map<String, Object> list(String tenant, String course, String id, int page, int size) {
        requireEnabled(false);
        if (page < 1 || page > 10000 || size < 1 || size > 100) throw error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Phân trang không hợp lệ");
        return operations.retryTransaction(() -> {
            var current = root(tenant, course, id);
            var filter = Criteria.where("tenantId").is(tenant).and("courseId").is(course).and("documentId").is(id);
            long total = mongo.count(Query.query(filter), VERSIONS) + 1;
            int offset = (page - 1) * size;
            List<Map<String, Object>> items = new ArrayList<>();
            if (offset == 0) items.add(view(current, true));
            if (items.size() < size) {
                var past = mongo.find(Query.query(filter).with(Sort.by(Sort.Direction.DESC, "documentVersion"))
                        .skip(Math.max(0, offset - 1L)).limit(size - items.size()), Document.class, VERSIONS);
                for (var row : past) items.add(view(row, false));
            }
            return Map.of("documentId", id, "currentVersion", number(current), "items", items, "page", page, "pageSize", size,
                    "total", total, "totalPages", (total + size - 1) / size);
        });
    }

    public Map<String, Object> detail(String tenant, String course, String id, int version) {
        requireEnabled(false);
        return operations.retryTransaction(() -> {
            var current = root(tenant, course, id);
            return view(number(current) == version ? current : retained(tenant, course, id, version, false), number(current) == version);
        });
    }

    private Document retained(String tenant, String course, String id, int version, boolean restore) {
        var row = mongo.findOne(Query.query(Criteria.where("_id").is(snapshotId(tenant, id, version)).and("tenantId").is(tenant)
                .and("courseId").is(course).and("documentId").is(id)), Document.class, VERSIONS);
        if (row == null) throw error(HttpStatus.NOT_FOUND, "RESOURCE_NOT_FOUND", "Không tìm thấy phiên bản lịch sử");
        if (restore && !"RETAINED".equals(row.getString("state"))) throw error(HttpStatus.CONFLICT, "VERSION_NOT_RESTORABLE", "Phiên bản không còn nguồn để khôi phục");
        return row;
    }

    public void validatePdf(String name, byte[] bytes) {
        if (bytes == null || bytes.length < 5 || bytes.length > maxBytes) throw error(HttpStatus.PAYLOAD_TOO_LARGE, "VERSION_FILE_LIMIT", "Kích thước PDF không hợp lệ");
        if (name == null || name.isBlank() || name.length() > 512 || name.chars().anyMatch(c -> c < 32 || c == 127)
                || !new String(bytes, 0, 5, StandardCharsets.US_ASCII).equals("%PDF-"))
            throw error(HttpStatus.UNSUPPORTED_MEDIA_TYPE, "DOCUMENT_INVALID_FILE", "Cần tệp PDF hợp lệ");
    }

    public void validateSize(long size) {
        if (size < 5 || size > maxBytes) throw error(HttpStatus.PAYLOAD_TOO_LARGE, "VERSION_FILE_LIMIT", "Kích thước PDF không hợp lệ");
    }

    public Map<String, Object> replace(String tenant, String course, String id, String actor, String key, int expected,
            String name, byte[] bytes, Runnable recheck) {
        validatePdf(name, bytes);
        String safe = name.replace('\\', '/'); safe = safe.substring(safe.lastIndexOf('/') + 1);
        if (safe.isBlank()) throw error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Tên PDF không hợp lệ");
        return mutate(tenant, course, id, actor, key, expected, safe, bytes, null, recheck);
    }

    public Map<String, Object> restore(String tenant, String course, String id, String actor, String key, int expected, int target, Runnable recheck) {
        requireEnabled(true);
        var replay = replay(tenant, course, id, actor, key, "restore", expected, Integer.toString(target));
        if (replay != null) return replay;
        var source = retained(tenant, course, id, target, true);
        if (target >= expected) throw error(HttpStatus.CONFLICT, "VERSION_NOT_RESTORABLE", "Chỉ khôi phục phiên bản trước");
        if (!(source.get("checksumSha256") instanceof String checksum) || !checksum.matches("[a-f0-9]{64}"))
            throw error(HttpStatus.CONFLICT, "VERSION_SOURCE_UNVERIFIED", "Nguồn cũ chưa có checksum hợp lệ");
        byte[] bytes = objects.read(source.getString("storageKey"), Math.toIntExact(maxBytes));
        if (!hash(bytes).equals(checksum) || !(source.get("byteSize") instanceof Number size) || size.longValue() != bytes.length)
            throw error(HttpStatus.CONFLICT, "VERSION_SOURCE_CHANGED", "Nguồn lịch sử không khớp checksum");
        validatePdf(source.getString("fileName"), bytes);
        return mutate(tenant, course, id, actor, key, expected, source.getString("fileName"), bytes, target, recheck);
    }

    private String operationId(String tenant, String course, String id, String actor, String key) {
        if (actor == null || !actor.matches("[a-f0-9]{24}") || key == null || !key.matches("[A-Za-z0-9._:-]{1,128}"))
            throw error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Cần Idempotency-Key và actor hợp lệ");
        return "vop-" + hash(String.join("|", tenant, course, id, actor, key));
    }

    private Map<String, Object> replay(String tenant, String course, String id, String actor, String key, String kind, int expected, String selection) {
        var current = root(tenant, course, id);
        var op = mongo.findById(operationId(tenant, course, id, actor, key), Document.class, OPERATIONS);
        if (op == null) return null;
        if (!Objects.equals(op.get("selection"), selection) || !Objects.equals(op.get("kind"), kind) || !Objects.equals(op.get("expectedVersion"), expected))
            throw error(HttpStatus.CONFLICT, "IDEMPOTENCY_CONFLICT", "Key đã dùng cho yêu cầu phiên bản khác");
        if ("ABORTED".equals(op.getString("state"))) throw error(HttpStatus.CONFLICT, "VERSION_OPERATION_ABORTED", "Lượt này đã hủy; dùng key mới sau khi kiểm tra phiên bản");
        return receipt(op, current);
    }

    private Map<String, Object> mutate(String tenant, String course, String id, String actor, String key, int expected,
            String name, byte[] bytes, Integer restoredFrom, Runnable recheck) {
        requireEnabled(true);
        String kind = restoredFrom == null ? "replace" : "restore";
        String checksum = hash(bytes), selection = restoredFrom == null ? checksum + ":" + hash(name) : restoredFrom.toString();
        var replay = replay(tenant, course, id, actor, key, kind, expected, selection);
        if (replay != null) return replay;
        String opId = operationId(tenant, course, id, actor, key), claim = UUID.randomUUID().toString();
        String prefix = "course-versions/v1/" + tenant + "/" + course + "/" + id + "/" + opId + "/";
        var op = operations.retryTransaction(() -> {
            var old = mongo.findById(opId, Document.class, OPERATIONS);
            if (old != null) return old;
            var row = root(tenant, course, id); checkCurrent(row, expected);
            // Serialize new S3 reservations with deletion of the parent document.
            var parent = Criteria.where("_id").is(id).and("tenantId").is(tenant).and("courseId").is(course)
                    .and("documentVersion").is(expected).and("deletedAt").is(null);
            if (mongo.updateFirst(Query.query(parent), new Update().inc("versionFence", 1), "documents")
                    .getMatchedCount() != 1) throw error(HttpStatus.CONFLICT, "VERSION_CONFLICT", "Stale document");
            Date now = new Date();
            var value = new Document("_id", opId).append("tenantId", tenant).append("courseId", course).append("documentId", id)
                    .append("actorId", actor).append("kind", kind).append("selection", selection).append("expectedVersion", expected)
                    .append("state", "UPLOADING").append("claim", claim).append("storageKey", prefix + "source.pdf")
                    .append("createdAt", now).append("leaseUntil", Date.from(Instant.now().plusSeconds(120)));
            mongo.insert(value, OPERATIONS);
            mongo.insert(new Document("_id", opId).append("kind", "ORPHAN").append("operationId", opId).append("tenantId", tenant)
                    .append("courseId", course).append("documentId", id).append("prefix", prefix).append("state", "PENDING")
                    .append("nextAt", Date.from(Instant.now().plusSeconds(300))).append("createdAt", now), CLEANUP);
            return value;
        });
        if (!claim.equals(op.getString("claim"))) {
            var duplicate = replay(tenant, course, id, actor, key, kind, expected, selection);
            if (duplicate == null) throw error(HttpStatus.CONFLICT, "VERSION_CONFLICT", "Thao tác đồng thời");
            return duplicate;
        }
        try {
            // S3 caps a version PUT at 60s. Do not start one on a nearly expired reservation.
            if (!mongo.exists(Query.query(Criteria.where("_id").is(opId).and("claim").is(claim)
                    .and("state").is("UPLOADING").and("leaseUntil").gt(Date.from(Instant.now().plusSeconds(60)))), OPERATIONS))
                throw error(HttpStatus.CONFLICT, "VERSION_OPERATION_ABORTED", "Upload lease expired");
            checkCurrent(root(tenant, course, id), expected);
            objects.put(op.getString("storageKey"), bytes);
            recheck.run();
            return operations.retryTransaction(() -> {
                var owned = mongo.findOne(Query.query(Criteria.where("_id").is(opId).and("state").is("UPLOADING").and("claim").is(claim)
                        .and("leaseUntil").gt(new Date())), Document.class, OPERATIONS);
                if (owned == null) throw error(HttpStatus.CONFLICT, "VERSION_OPERATION_ABORTED", "Reservation đã hết hạn");
                var row = root(tenant, course, id); checkCurrent(row, expected);
                if (restoredFrom != null) {
                    retained(tenant, course, id, restoredFrom, true);
                    var fence = mongo.updateFirst(Query.query(Criteria.where("_id").is(snapshotId(tenant, id, restoredFrom)).and("state").is("RETAINED")), new Update().inc("restoreFence", 1), VERSIONS);
                    if (fence.getModifiedCount() != 1) throw error(HttpStatus.CONFLICT, "VERSION_NOT_RESTORABLE", "Nguồn đang được dọn");
                }
                int next = expected + 1; Date now = new Date();
                var snapshot = new Document("_id", snapshotId(tenant, id, expected)).append("tenantId", tenant).append("courseId", course)
                        .append("documentId", id).append("documentVersion", expected).append("state", "RETAINED").append("archivedAt", now);
                for (String field : List.of("fileName", "byteSize", "checksumSha256", "storageKey", "status", "pageCount", "chunkCount", "createdAt", "finishedAt", "currentAttemptId", "activeGeneration", "restoredFrom"))
                    if (row.containsKey(field)) snapshot.put(field, row.get(field));
                if (row.get("versionCreatedAt") instanceof Date versionDate) snapshot.put("createdAt", versionDate);
                mongo.insert(snapshot, VERSIONS);
                String job = IngestionJobIds.forVersion(id, next);
                var updated = mongo.updateFirst(Query.query(Criteria.where("_id").is(id).and("tenantId").is(tenant).and("courseId").is(course).and("documentVersion").is(expected)
                        .and("status").in("COMPLETED", "FAILED")), new Update().set("documentVersion", next).set("storageKey", owned.getString("storageKey"))
                        .set("fileName", name).set("byteSize", bytes.length).set("checksumSha256", checksum).set("status", "UPLOADED")
                        .unset("currentAttemptId").set("updatedAt", now).set("versionCreatedAt", now).set("restoredFrom", restoredFrom).unset("activeGeneration")
                        .unset("artifactExcerpt").unset("finishedAt").unset("pageCount").unset("chunkCount").unset("failureCode"), "documents");
                if (updated.getModifiedCount() != 1) throw error(HttpStatus.CONFLICT, "VERSION_CONFLICT", "Phiên bản hiện tại đã thay đổi");
                mongo.updateMulti(Query.query(Criteria.where("tenantId").is(tenant).and("documentId").is(id).and("documentVersion").is(expected).and("status").is("PENDING")),
                        new Update().set("status", "CANCELLED"), "ingestion_outbox");
                // A new content version is a new D03 registration, never a fabricated legacy job.
                // Registration and the version switch commit atomically; no execution attempt is allocated here.
                mongo.insert(new Document("_id", job).append("tenantId", tenant).append("documentId", id).append("documentVersion", next)
                        .append("ingestionAuthority", "D03").append("status", "UPLOADED").append("createdAt", now), "ingestion_jobs");
                mongo.insert(new Document("_id", job).append("tenantId", tenant).append("documentId", id).append("documentVersion", next)
                        .append("registration", "D03_REGISTERED").append("attemptCount", 0).append("fencingToken", 0L)
                        .append("state", "REGISTERED").append("createdAt", now), "extraction_message_attempts");
                mongo.insert(new Document("_id", job).append("tenantId", tenant).append("documentId", id).append("documentVersion", next)
                        .append("jobId", job).append("eventType", com.linh.document.constants.DocumentContract.INGEST_EVENT)
                        .append("state", "PENDING").append("createdAt", now), "extraction_publication_intents");
                mongo.updateFirst(Query.query(Criteria.where("_id").is(opId)), new Update().set("state", "ACCEPTED").set("acceptedVersion", next)
                        .set("jobId", job).set("publicationState", "PENDING").set("publicationNextAt", now)
                        .set("acceptedAt", now).unset("claim"), OPERATIONS);
                mongo.updateFirst(Query.query(Criteria.where("_id").is(opId)), new Update().set("state", "CANCELLED"), CLEANUP);
                mongo.insert(new Document("tenantId", tenant).append("documentId", id).append("actorId", actor).append("action", "document:version:" + kind)
                        .append("documentVersion", next).append("createdAt", now), "document_operation_audit");
                return receipt(mongo.findById(opId, Document.class, OPERATIONS), root(tenant, course, id));
            });
        } catch (RuntimeException failure) {
            // Never delete a speculative blob: an uncertain commit may already reference it.
            mongo.updateFirst(Query.query(Criteria.where("_id").is(opId).and("state").is("UPLOADING").and("claim").is(claim)), new Update().set("state", "ABORTED"), OPERATIONS);
            throw failure;
        }
    }

    private void checkCurrent(Document row, int expected) {
        if (expected < 1 || expected == Integer.MAX_VALUE || number(row) != expected) throw error(HttpStatus.CONFLICT, "VERSION_CONFLICT", "Cần đúng expectedVersion hiện tại");
        if (!"COMPLETED".equals(row.getString("status")) && !"FAILED".equals(row.getString("status"))) throw error(HttpStatus.CONFLICT, "VERSION_BUSY", "Chờ lượt xử lý hiện tại kết thúc");
    }

    public Map<String, Object> operation(String tenant, String course, String id, String opId, String actor) {
        requireEnabled(false);
        var row = mongo.findOne(Query.query(Criteria.where("_id").is(opId).and("tenantId").is(tenant).and("courseId").is(course)
                .and("documentId").is(id).and("actorId").is(actor)), Document.class, OPERATIONS);
        if (row == null) throw error(HttpStatus.NOT_FOUND, "RESOURCE_NOT_FOUND", "Không tìm thấy thao tác");
        return receipt(row, root(tenant, course, id));
    }

    public Map<String, Object> purge(String tenant, String course, String id, int version, int expected, String actor) {
        requireEnabled(false);
        return operations.retryTransaction(() -> {
            var current = root(tenant, course, id);
            if (number(current) != expected || version >= expected) throw error(HttpStatus.CONFLICT, "VERSION_CONFLICT", "Không dọn phiên bản hiện tại hoặc mới hơn");
            var past = retained(tenant, course, id, version, false);
            if (!"RETAINED".equals(past.getString("state"))) return view(past, false);
            String job = "vp-" + hash(snapshotId(tenant, id, version));
            mongo.updateFirst(Query.query(Criteria.where("_id").is(id).and("documentVersion").is(expected)), new Update().inc("versionFence", 1), "documents");
            mongo.updateFirst(Query.query(Criteria.where("_id").is(past.getString("_id")).and("state").is("RETAINED")), new Update().set("state", "PURGING").set("cleanupJobId", job), VERSIONS);
            mongo.insert(new Document("_id", job).append("kind", "PURGE").append("tenantId", tenant).append("courseId", course).append("documentId", id)
                    .append("documentVersion", version).append("storageKey", past.getString("storageKey")).append("state", "PENDING")
                    .append("nextAt", new Date()).append("createdAt", new Date()), CLEANUP);
            mongo.insert(new Document("tenantId", tenant).append("documentId", id).append("documentVersion", version).append("actorId", actor)
                    .append("action", "document:version:purge").append("createdAt", new Date()), "document_operation_audit");
            return view(retained(tenant, course, id, version, false), false);
        });
    }

    static Map<String, Object> view(Document row, boolean current) {
        var value = new LinkedHashMap<String, Object>();
        for (String field : List.of("documentVersion", "fileName", "byteSize", "status", "pageCount", "chunkCount", "restoredFrom")) value.put(field, row.get(field));
        value.put("state", current ? "CURRENT" : row.getString("state")); value.put("current", current);
        for (String field : List.of("createdAt", "archivedAt", "finishedAt")) value.put(field, row.get(field) instanceof Date at ? at.toInstant().toString() : null);
        if (current && row.get("versionCreatedAt") instanceof Date at) value.put("createdAt", at.toInstant().toString());
        value.put("restorable", !current && "RETAINED".equals(row.getString("state")) && row.get("checksumSha256") instanceof String hash && hash.matches("[a-f0-9]{64}"));
        value.put("cleanupPending", "PURGING".equals(row.getString("state")));
        return value;
    }

    static Map<String, Object> receipt(Document op, Document root) {
        var value = new LinkedHashMap<String, Object>();
        value.put("operationId", op.getString("_id")); value.put("state", op.getString("state")); value.put("acceptedVersion", op.get("acceptedVersion"));
        value.put("currentVersion", number(root)); value.put("isCurrent", Objects.equals(op.get("acceptedVersion"), root.get("documentVersion")));
        value.put("attemptId", op.get("attemptId")); value.put("jobId", op.get("jobId")); return value;
    }
}
