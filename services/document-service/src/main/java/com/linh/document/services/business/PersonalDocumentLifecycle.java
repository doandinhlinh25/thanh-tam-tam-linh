package com.linh.document.services.business;

import static com.linh.document.services.business.DocumentOperationsService.error;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.linh.document.services.authorization.PersonalDocumentAuthorizationGateway.Actor;
import com.linh.document.services.storage.IDocumentObjectStore;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.*;
import org.bson.Document;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.FindAndModifyOptions;
import org.springframework.data.mongodb.core.query.*;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

/** Private stream, private leases and durable object cleanup; does not implement an ingestion engine. */
@Service
@EnableScheduling
@ConditionalOnProperty(name = "document.personal.enabled", havingValue = "true")
public class PersonalDocumentLifecycle {
    private final PersonalDocumentService library;
    private final MongoTemplate mongo;
    private final IDocumentObjectStore objects;
    private final StringRedisTemplate redis;
    private final ObjectMapper mapper;
    @org.springframework.beans.factory.annotation.Value("${document.notifications.events-enabled:false}")
    private boolean notificationsEnabled;
    private static final List<String> STAGES = List.of("processing", "extracting", "chunking", "embedding", "indexing");
    private static final DefaultRedisScript<Long> PUBLISH = new DefaultRedisScript<>(
        "if redis.call('EXISTS',KEYS[1]) == 1 then return 0 end redis.call('XADD',KEYS[2],'*','payload',ARGV[1]); redis.call('SET',KEYS[1],'1'); return 1", Long.class);
    public PersonalDocumentLifecycle(PersonalDocumentService library, MongoTemplate mongo, IDocumentObjectStore objects,
            StringRedisTemplate redis, ObjectMapper mapper) {
        this.library = library; this.mongo = mongo; this.objects = objects; this.redis = redis; this.mapper = mapper;
    }
    private void ready() {
        library.requireEnabled();
        if (!library.workerReady()) throw error(HttpStatus.FORBIDDEN, "WORKER_NOT_READY", "Chưa xác nhận worker riêng tư tương thích");
    }
    private Criteria work(Actor actor, String id, String attempt) {
        return Criteria.where("_id").is(id).and("tenantId").is(actor.tenantId()).and("ownerUserId").is(actor.userId())
                .and("attemptId").is(attempt).and("deletedAt").is(null);
    }
    public Map<String, Object> claim(Actor actor, String id, String attempt) {
        ready();
        String lease = UUID.randomUUID().toString();
        var row = mongo.findAndModify(Query.query(work(actor, id, attempt).and("status").in("UPLOADED", "QUEUED")),
                new Update().set("status", "PROCESSING").set("stage", "processing").set("startedAt", new Date())
                        .set("heartbeatAt", new Date()).set("leaseHash", tokenHash(lease)).set("leaseUntil", Date.from(Instant.now().plusSeconds(60))),
                FindAndModifyOptions.options().returnNew(true), Document.class, PersonalDocumentService.FILES);
        if (row == null) throw error(HttpStatus.CONFLICT, "PROCESSING_CONFLICT", "Work item không còn sẵn sàng");
        var result = new LinkedHashMap<String, Object>(Map.of("tenantId", actor.tenantId(), "ownerUserId", actor.userId(), "documentId", id, "attemptId", attempt,
                "generation", attempt, "leaseToken", lease, "leaseSeconds", 60, "storageKey", row.getString("storageKey"),
                "artifactManifestKey", PersonalDocumentService.prefix(actor, id) + "processing/" + attempt + "/manifest.json"));
        result.put("contentType", row.getString("contentType")); result.put("format", row.getString("format")); return result;
    }
    public Map<String, Object> event(Actor actor, String id, String attempt, String lease, String type, String stage,
            Integer pages, Integer chunks, String failure, boolean committed, String generation) {
        ready();
        if (!Set.of("HEARTBEAT", "COMPLETED", "FAILED").contains(type) || lease == null || lease.length() > 128
                || (stage != null && (!"HEARTBEAT".equals(type) || !STAGES.contains(stage))))
            throw error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Sự kiện worker không hợp lệ");
        var current = library.find(actor, id, false);
        if (!attempt.equals(current.getString("attemptId"))) throw error(HttpStatus.CONFLICT, "PROCESSING_CONFLICT", "Attempt không khớp");
        String digest = tokenHash(String.join("|", type, Objects.toString(pages), Objects.toString(chunks), Objects.toString(failure),
                Boolean.toString(committed), Objects.toString(generation)));
        if (type.equals(current.getString("status")) && digest.equals(current.getString("terminalHash")) && tokenHash(lease).equals(current.getString("terminalLeaseHash")))
            return Map.of("accepted", true, "status", type);
        boolean validPages = pages != null ? pages > 0 : "DOCX".equals(current.getString("format"));
        if ("COMPLETED".equals(type) && (!committed || !attempt.equals(generation) || !validPages || chunks == null || chunks < 0))
            throw error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Cần số trang/chunks và generation đã xử lý thật");
        if ("COMPLETED".equals(type) && !objects.exists(PersonalDocumentService.prefix(actor, id) + "processing/" + attempt + "/manifest.json"))
            throw error(HttpStatus.CONFLICT, "ARTIFACTS_NOT_COMMITTED", "Chưa có manifest xử lý thật");
        return library.transaction(() -> {
            var row = mongo.findOne(Query.query(work(actor, id, attempt).and("status").is("PROCESSING").and("leaseHash").is(tokenHash(lease))
                    .and("leaseUntil").gt(new Date())), Document.class, PersonalDocumentService.FILES);
            if (row == null) throw error(HttpStatus.CONFLICT, "PROCESSING_CONFLICT", "Lease hết hạn hoặc tài liệu đã xóa");
            var update = new Update().set("heartbeatAt", new Date()).set("updatedAt", new Date());
            if ("HEARTBEAT".equals(type)) {
                if (stage != null) {
                    if (STAGES.indexOf(stage) < STAGES.indexOf(row.getString("stage"))) throw error(HttpStatus.CONFLICT, "PROCESSING_CONFLICT", "Stage cũ");
                    update.set("stage", stage);
                }
                update.set("leaseUntil", Date.from(Instant.now().plusSeconds(60)));
            } else {
                update.set("status", type).set("stage", type.toLowerCase(Locale.ROOT)).set("finishedAt", new Date())
                        .set("terminalHash", digest).set("terminalLeaseHash", tokenHash(lease)).unset("leaseHash").unset("leaseUntil");
                if ("COMPLETED".equals(type)) update.set("pageCount", pages).set("chunkCount", chunks).set("activeGeneration", generation).unset("failureCode");
                else update.set("failureCode", DocumentOperationsService.safeFailure(failure));
            }
            var changed = mongo.updateFirst(Query.query(work(actor, id, attempt).and("status").is("PROCESSING").and("leaseHash").is(tokenHash(lease))
                    .and("leaseUntil").gt(new Date())), update, PersonalDocumentService.FILES);
            if (changed.getModifiedCount() != 1) throw error(HttpStatus.CONFLICT, "PROCESSING_CONFLICT", "Lease đã thay đổi");
            if (notificationsEnabled && !"HEARTBEAT".equals(type)) NotificationOutbox.record(mongo, row, attempt, type);
            return Map.of("accepted", true, "status", "HEARTBEAT".equals(type) ? "PROCESSING" : type);
        });
    }
    @Scheduled(fixedDelay = 5000) public void tick() {
        if (library.workerReady()) dispatch();
        if (notificationsEnabled) {
            for (var row : mongo.find(Query.query(Criteria.where("deletedAt").is(null).and("status").is("PROCESSING").and("leaseUntil").lte(new Date())).limit(100), Document.class, PersonalDocumentService.FILES)) {
                library.transaction(() -> {
                    var expired = mongo.updateFirst(Query.query(Criteria.where("_id").is(row.getString("_id")).and("attemptId").is(row.getString("attemptId"))
                            .and("deletedAt").is(null).and("status").is("PROCESSING").and("leaseUntil").lte(new Date())),
                            new Update().set("status", "FAILED").set("stage", "lease_expired").set("failureCode", "WORKER_LEASE_EXPIRED")
                                    .set("finishedAt", new Date()).set("updatedAt", new Date()).unset("leaseHash").unset("leaseUntil"), PersonalDocumentService.FILES);
                    if (expired.getModifiedCount() == 1) NotificationOutbox.record(mongo, row, row.getString("attemptId"), "FAILED");
                    return true;
                });
            }
        } else mongo.updateMulti(Query.query(Criteria.where("deletedAt").is(null).and("status").is("PROCESSING").and("leaseUntil").lte(new Date())),
                new Update().set("status", "FAILED").set("stage", "lease_expired").set("failureCode", "WORKER_LEASE_EXPIRED")
                        .set("finishedAt", new Date()).set("updatedAt", new Date()).unset("leaseHash").unset("leaseUntil"), PersonalDocumentService.FILES);
        mongo.updateMulti(Query.query(Criteria.where("deletedAt").is(null).and("status").is("UPLOADING").and("uploadLeaseUntil").lte(new Date())),
                new Update().set("status", "FAILED_UPLOAD").set("stage", "upload_interrupted").set("failureCode", "UPLOAD_FAILED")
                        .unset("uploadClaim").unset("uploadLeaseUntil"), PersonalDocumentService.FILES);
        cleanup();
    }
    private Document acquire(String collection, String claim) {
        return mongo.findAndModify(Query.query(Criteria.where("status").is("PENDING").and("nextAt").lte(new Date())
                        .andOperator(new Criteria().orOperator(Criteria.where("claimUntil").exists(false), Criteria.where("claimUntil").lte(new Date())))),
                new Update().set("claimOwner", claim).set("claimUntil", Date.from(Instant.now().plusSeconds(30))),
                FindAndModifyOptions.options().returnNew(true), Document.class, collection);
    }
    private void retry(String collection, Document row, String claim, boolean failed) {
        int failures = row.getInteger("failures", 0) + (failed ? 1 : 0);
        mongo.updateFirst(Query.query(Criteria.where("_id").is(row.getString("_id")).and("claimOwner").is(claim)),
                new Update().set("nextAt", Date.from(Instant.now().plusSeconds(failed ? Math.min(300, 1L << Math.min(failures, 8)) : 5)))
                        .set("failures", failures).set("status", failures >= 20 ? "BLOCKED" : "PENDING").unset("claimOwner").unset("claimUntil"), collection);
    }
    public void dispatch() {
        if (!library.workerReady()) return;
        for (int i = 0; i < 10; i++) {
            String claim = UUID.randomUUID().toString(); var row = acquire(PersonalDocumentService.OUTBOX, claim); if (row == null) break;
            try {
                var document = mongo.findById(row.getString("_id"), Document.class, PersonalDocumentService.FILES);
                if (document == null || document.get("deletedAt") != null) {
                    mongo.updateFirst(Query.query(Criteria.where("_id").is(row.getString("_id")).and("claimOwner").is(claim)),
                            new Update().set("status", "CANCELLED").unset("claimOwner").unset("claimUntil"), PersonalDocumentService.OUTBOX); continue;
                }
                String payload = mapper.writeValueAsString(Map.of("event", "personal-document.ingest.requested", "eventVersion", 1,
                        "accessScope", "PERSONAL", "tenantId", document.getString("tenantId"), "ownerUserId", document.getString("ownerUserId"),
                        "documentId", row.getString("_id"), "attemptId", document.getString("attemptId"), "jobId", document.getString("jobId"),
                        "contentType", document.getString("contentType"), "format", document.getString("format")));
                Long published = redis.execute(PUBLISH, List.of("personal-document:published:" + row.getString("_id"), "personal-document-ingestion"), payload);
                if (published == null || (published != 0 && published != 1)) throw new IllegalStateException("Private queue not confirmed");
                library.transaction(() -> {
                    mongo.updateFirst(Query.query(Criteria.where("_id").is(row.getString("_id")).and("claimOwner").is(claim).and("status").is("PENDING")),
                            new Update().set("status", "SENT").set("sentAt", new Date()).unset("claimOwner").unset("claimUntil"), PersonalDocumentService.OUTBOX);
                    mongo.updateFirst(Query.query(Criteria.where("_id").is(row.getString("_id")).and("deletedAt").is(null).and("status").is("UPLOADED")),
                            new Update().set("status", "QUEUED").set("stage", "queued").set("queuedAt", new Date()), PersonalDocumentService.FILES); return true;
                });
            } catch (RuntimeException | com.fasterxml.jackson.core.JsonProcessingException e) { retry(PersonalDocumentService.OUTBOX, row, claim, true); }
        }
    }
    public void cleanup() {
        for (int i = 0; i < 10; i++) {
            String claim = UUID.randomUUID().toString(); var row = acquire(PersonalDocumentService.CLEANUP, claim); if (row == null) break;
            try {
                var actor = new Actor(row.getString("tenantId"), row.getString("ownerUserId"));
                if (!objects.removePrefix(PersonalDocumentService.prefix(actor, row.getString("_id")))) { retry(PersonalDocumentService.CLEANUP, row, claim, false); continue; }
                library.transaction(() -> {
                    var changed = mongo.updateFirst(Query.query(Criteria.where("_id").is(row.getString("_id")).and("claimOwner").is(claim).and("status").is("PENDING")),
                            new Update().set("status", "DONE").unset("claimOwner").unset("claimUntil"), PersonalDocumentService.CLEANUP);
                    if (changed.getModifiedCount() == 1) {
                        library.releaseStorage(actor, row.getString("_id"));
                        mongo.updateFirst(Query.query(Criteria.where("_id").is(row.getString("_id"))
                            .and("tenantId").is(actor.tenantId()).and("ownerUserId").is(actor.userId()).and("deletedAt").ne(null)),
                            new Update().set("status", "DELETED").unset("storageKey").unset("fileName").unset("checksum").unset("pageCount").unset("chunkCount"), PersonalDocumentService.FILES);
                    }
                    return true;
                });
            } catch (RuntimeException e) { retry(PersonalDocumentService.CLEANUP, row, claim, true); }
        }
    }
    private static String tokenHash(String value) { return PersonalDocumentService.hash(value.getBytes(StandardCharsets.UTF_8)); }
}
