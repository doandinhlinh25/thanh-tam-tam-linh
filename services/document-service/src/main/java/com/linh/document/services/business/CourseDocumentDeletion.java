package com.linh.document.services.business;

import static com.linh.document.services.business.DocumentOperationsService.error;
import static com.linh.document.services.business.DocumentVersionService.hash;
import static com.linh.document.services.business.DocumentVersionService.number;

import java.util.Date;
import java.util.List;
import java.util.Map;
import org.bson.Document;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.data.mongodb.core.query.Update;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

/** One durable deletion per immutable course document identity, including retries. */
@Service
@ConditionalOnProperty(name = "document.course-deletion.enabled", havingValue = "true")
public class CourseDocumentDeletion {
    static final String JOBS = "course_document_deletions";
    private final MongoTemplate mongo;
    private final DocumentOperationsService transactions;

    public CourseDocumentDeletion(MongoTemplate mongo, DocumentOperationsService transactions) {
        this.mongo = mongo;
        this.transactions = transactions;
    }

    static String jobId(String tenant, String course, String id) {
        return "del-" + hash(tenant + "|" + course + "|" + id);
    }

    static Criteria parent(String tenant, String course, String id) {
        return Criteria.where("_id").is(id).and("tenantId").is(tenant).and("courseId").is(course)
                .and("accessScope").is("COURSE");
    }

    static Criteria related(String tenant, String course, String id) {
        return Criteria.where("tenantId").is(tenant).and("documentId").is(id)
                .and("courseId").in(course, null);
    }

    public Map<String, Object> progress(String tenant, String course, String id) {
        var job = mongo.findById(jobId(tenant, course, id), Document.class, JOBS);
        if (job == null || !tenant.equals(job.getString("tenantId")) || !course.equals(job.getString("courseId"))
                || !id.equals(job.getString("documentId"))) throw missing();
        return view(job);
    }

    private static Map<String, Object> view(Document job) {
        return Map.of("documentId", job.getString("documentId"), "deletionId", job.getString("_id"),
                "status", "DONE".equals(job.getString("state")) ? "DELETED" : "DELETING",
                "cleanupStatus", job.getString("state"), "deletedAt", job.getDate("createdAt").toInstant().toString());
    }

    private static RuntimeException missing() {
        return error(HttpStatus.NOT_FOUND, "RESOURCE_NOT_FOUND", "Không tìm thấy tài liệu hoặc yêu cầu xóa");
    }

    public Map<String, Object> accept(String tenant, String course, String id, String actor) {
        return transactions.retryTransaction(() -> {
            var doc = mongo.findOne(Query.query(parent(tenant, course, id)), Document.class, "documents");
            if (doc == null) throw missing();
            if (doc.get("deletedAt") != null) return progress(tenant, course, id);
            String key = jobId(tenant, course, id);
            int version = number(doc);
            var now = new Date();
            var live = parent(tenant, course, id).and("deletedAt").is(null).and("documentVersion").is(version);
            var tombstone = new Update().set("status", "DELETING").set("deletedAt", now).set("updatedAt", now)
                    .set("deletionId", key).inc("versionFence", 1).inc("extractionRevision", 1)
                    .unset("activeVectorIndex").unset("indexStatus").unset("activeGeneration").unset("artifactExcerpt");
            if (mongo.updateFirst(Query.query(live), tombstone, "documents").getMatchedCount() != 1) throw missing();
            var scope = Query.query(related(tenant, course, id));
            mongo.updateMulti(scope, new Update().set("state", "CANCELLED").set("commitPhase", "FENCED")
                    .set("publishState", "CANCELLED").inc("fencingToken", 1).unset("publishClaim")
                    .unset("leaseUntil").unset("publishAfter"), "extraction_message_attempts");
            mongo.updateMulti(scope, new Update().set("state", "CANCELLED").unset("claimToken")
                    .unset("leaseUntil"), "extraction_publication_intents");
            for (var collection : List.of("ingestion_jobs", "ingestion_attempts", "ingestion_outbox")) {
                mongo.updateMulti(scope, new Update().set("status", "CANCELLED").unset("claimOwner")
                        .unset("leaseUntil"), collection);
            }
            var job = new Document("_id", key).append("tenantId", tenant).append("courseId", course)
                    .append("documentId", id).append("documentVersion", version)
                    .append("createdAt", now).append("nextAt", now).append("state", "PENDING");
            mongo.insert(job, JOBS);
            mongo.insert(new Document("_id", key).append("tenantId", tenant).append("courseId", course)
                    .append("documentId", id).append("documentVersion", version).append("actorId", actor)
                    .append("action", "document:delete").append("createdAt", now), "document_operation_audit");
            return view(job);
        });
    }
}
