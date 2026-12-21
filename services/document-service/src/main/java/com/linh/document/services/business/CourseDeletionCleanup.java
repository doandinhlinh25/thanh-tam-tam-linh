package com.linh.document.services.business;

import static com.linh.document.services.business.CourseDocumentDeletion.*;
import static com.linh.document.services.business.DocumentVersionService.*;
import static org.springframework.data.mongodb.core.query.Criteria.where;
import static org.springframework.data.mongodb.core.query.Query.query;

import com.linh.document.services.storage.IDocumentObjectStore;
import com.linh.document.services.storage.StorageQuotaService;
import java.time.Instant;
import java.util.Date;
import java.util.List;
import java.util.UUID;
import java.util.regex.Pattern;
import org.bson.Document;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.data.mongodb.core.FindAndModifyOptions;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.*;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

@Service
@ConditionalOnProperty(name = "document.course-deletion.enabled", havingValue = "true")
public class CourseDeletionCleanup {
    private static final List<String> COURSE = List.of("document_chunk_vectors", CLEANUP, OPERATIONS, VERSIONS);
    private static final List<String> INGESTION = List.of("extracted_pages", "extraction_publication_intents",
            "extraction_message_attempts", "ingestion_outbox", "ingestion_attempts", "ingestion_jobs");
    private final MongoTemplate mongo;
    private final DocumentOperationsService transactions;
    private final IDocumentObjectStore objects;
    private final StorageQuotaService quota;
    private final boolean events;

    public CourseDeletionCleanup(MongoTemplate mongo, DocumentOperationsService transactions,
            IDocumentObjectStore objects, StorageQuotaService quota,
            @Value("${document.notifications.events-enabled:false}") boolean events) {
        this.mongo = mongo;
        this.transactions = transactions;
        this.objects = objects;
        this.quota = quota;
        this.events = events;
    }

    private record Claim(String key, String token, String tenant, String course, String id, int version) {
        Criteria scope() {
            return where("tenantId").is(tenant).and("courseId").is(course).and("documentId").is(id);
        }

        Query owned() {
            return query(where("_id").is(key).and("claimOwner").is(token).and("claimUntil").gt(new Date())
                    .and("state").is("PENDING"));
        }

        Query deleting() {
            return query(parent(tenant, course, id).and("documentVersion").is(version)
                    .and("deletionId").is(key).and("status").is("DELETING").and("deletedAt").ne(null));
        }

        String prefix() {
            if (!tenant.matches("[a-f0-9]{24}") || !course.matches("[a-f0-9]{24}")
                    || !id.matches("[A-Za-z0-9_-]{1,128}") || !jobId(tenant, course, id).equals(key))
                throw new IllegalStateException("Invalid deletion identity");
            return tenant + "/" + course + "/" + id + "/";
        }
    }

    private static Date after(int seconds) {
        return Date.from(Instant.now().plusSeconds(seconds));
    }

    @Scheduled(fixedDelayString = "${document.course-deletion.cleanup-ms:5000}")
    public void sweep() {
        var now = new Date();
        String token = UUID.randomUUID().toString();
        var ready = where("state").is("PENDING").and("nextAt").lte(now)
                .orOperator(where("claimUntil").exists(false), where("claimUntil").lte(now));
        var row = mongo.findAndModify(query(ready).with(org.springframework.data.domain.Sort.by("nextAt")),
                new Update().set("claimOwner", token).set("claimUntil", after(300)).inc("attempts", 1),
                FindAndModifyOptions.options().returnNew(true), Document.class, JOBS);
        if (row == null) return;
        var claim = new Claim(row.getString("_id"), token, row.getString("tenantId"), row.getString("courseId"),
                row.getString("documentId"), row.getInteger("documentVersion"));
        try {
            if (!removeSources(claim)) {
                defer(claim, "SOURCE_PENDING", 5);
                return;
            }
            for (var collection : COURSE) drain(claim, collection, true);
            for (var collection : INGESTION) drain(claim, collection, false);
            finish(claim);
        } catch (RuntimeException failure) {
            defer(claim, "COURSE_CLEANUP_DELAYED", 30);
        }
    }

    private void defer(Claim claim, String reason, int delay) {
        mongo.updateFirst(claim.owned(), new Update().unset("claimOwner").unset("claimUntil")
                .set("nextAt", after(delay)).set("safeFailureCode", reason), JOBS);
    }

    private boolean removeSources(Claim claim) {
        String legacy = claim.prefix(), managed = "course-versions/v1/" + legacy;
        var doc = mongo.findOne(claim.deleting(), Document.class, "documents");
        if (doc == null) throw new IllegalStateException("Missing deletion fence");
        if (mongo.exists(query(claim.scope().and("state").is("UPLOADING").and("leaseUntil").gt(new Date())), OPERATIONS))
            return false;
        var allowed = Pattern.compile("^(?:" + Pattern.quote(legacy) + "[1-9][0-9]{0,9}\\.pdf|"
                + Pattern.quote(managed) + "vop-[a-f0-9]{64}/source\\.pdf)$");
        if (!allowed.matcher(doc.getString("storageKey")).matches()
                || mongo.exists(query(claim.scope().and("state").ne("PURGED").and("storageKey").not().regex(allowed)), VERSIONS))
            throw new IllegalStateException("Unverified source reference");
        // A nonempty listing always needs another pass, even after a successful batch delete.
        return objects.removeCourseSources(claim.tenant, claim.course, claim.id);
    }

    private void drain(Claim claim, String collection, boolean courseScoped) {
        while (!Thread.currentThread().isInterrupted()) {
            long count = transactions.retryTransaction(() -> {
                var scope = courseScoped ? claim.scope() : related(claim.tenant, claim.course, claim.id);
                long removed = DocumentVersionCleanup.removeBatch(mongo, scope, collection);
                if (removed > 0 && mongo.updateFirst(claim.owned(), new Update().inc("batches", 1)
                        .set("claimUntil", after(300)), JOBS).getMatchedCount() != 1)
                    throw new IllegalStateException("Expired deletion lease");
                return removed;
            });
            if (count == 0) return;
        }
        throw new IllegalStateException("Cleanup interrupted");
    }

    /** A delayed PUT can outlive an expired upload or processing lease. Never refund or emit again. */
    @Scheduled(fixedDelayString = "${document.course-deletion.reconcile-ms:5000}")
    public void reconcile() {
        String token = UUID.randomUUID().toString();
        var due = where("state").is("DONE").and("recheckAt").lte(new Date());
        var row = mongo.findAndModify(query(due).with(org.springframework.data.domain.Sort.by("recheckAt")),
                new Update().set("recheckAt", after(300)).set("recheckOwner", token),
                FindAndModifyOptions.options().returnNew(true), Document.class, JOBS);
        if (row == null) return;
        var claim = new Claim(row.getString("_id"), token, row.getString("tenantId"), row.getString("courseId"),
                row.getString("documentId"), row.getInteger("documentVersion"));
        claim.prefix();
        var deleted = parent(claim.tenant, claim.course, claim.id).and("status").is("DELETED")
                .and("deletionId").is(claim.key).and("deletedAt").ne(null);
        if (!mongo.exists(query(deleted), "documents")) return;
        boolean empty = objects.removeCourseSources(claim.tenant, claim.course, claim.id);
        mongo.updateFirst(query(where("_id").is(claim.key).and("recheckOwner").is(token)),
                new Update().unset("recheckOwner").set("recheckAt", after(empty ? 86400 : 5)), JOBS);
    }

    private void finish(Claim claim) {
        transactions.retryTransaction(() -> {
            var now = new Date();
            var done = new Update().set("state", "DONE").set("finishedAt", now).set("recheckAt", after(300))
                    .unset("claimOwner").unset("claimUntil").unset("safeFailureCode").unset("nextAt");
            if (mongo.updateFirst(claim.owned(), done, JOBS).getMatchedCount() != 1)
                throw new IllegalStateException("Expired deletion lease");
            var deleted = new Update().set("status", "DELETED").set("updatedAt", now)
                    .set("storageKey", "deleted/" + claim.key).unset("fileName").unset("checksumSha256")
                    .unset("currentAttemptId").unset("pageCount").unset("chunkCount").unset("restoredFrom");
            var doc = mongo.findAndModify(claim.deleting(), deleted, Document.class, "documents");
            if (doc == null) throw new IllegalStateException("Missing deletion fence");
            quota.releaseDeletedCourse(claim.tenant, claim.id);
            if (events) NotificationOutbox.record(mongo, doc, claim.key, "DELETED");
            return true;
        });
    }
}
