package com.linh.document.services.extraction.impl;

import com.linh.document.repository.DocumentsRepository;
import com.linh.document.repository.ExtractedPagesRepository;
import com.linh.document.services.extraction.ExtractedPage;
import com.mongodb.client.result.UpdateResult;
import com.mongodb.MongoException;
import java.time.Instant;
import java.util.List;
import org.bson.Document;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.BasicQuery;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.data.mongodb.core.query.Update;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

/** Commit trang đã trích xuất với fencing trên document, job và attempt MongoDB. */
@Service
public class ExtractionCommitService {
    private static final String ATTEMPTS = "extraction_message_attempts";
    private static final String PROCESSING = "PROCESSING";
    private static final String AUDIT = "extraction_message_audit";
    private final MongoTemplate mongo;
    private final TransactionTemplate transactions;
    private final ExtractedPagesRepository pages;

    /**
     * @param mongo cơ sở dữ liệu Document
     * @param transactions transaction manager MongoDB
     * @param pages repository trang đã trích xuất
     */
    public ExtractionCommitService(MongoTemplate mongo, TransactionTemplate transactions,
            ExtractedPagesRepository pages) {
        this.mongo = mongo;
        this.transactions = transactions;
        this.pages = pages;
    }

    /**
     * Commit tương thích với caller hiện có và yêu cầu source identity trong ledger.
     * Token cũ hoặc document đã đổi bị từ chối.
     *
     * @param tenantId tenant sở hữu
     * @param documentId document sở hữu
     * @param version phiên bản đã trích xuất
     * @param jobId tác vụ extraction
     * @param attemptToken token quyền sở hữu đã được cấp bền vững
     * @param ownerId worker hiện hành
     * @param fencingToken counter quyền sở hữu đã cấp
     * @param extracted trang PDF đã đọc bên ngoài transaction
     */
    public void commit(String tenantId, String documentId, int version, String jobId,
            String attemptToken, String ownerId, long fencingToken, List<ExtractedPage> extracted) {
        commitInternal(tenantId, documentId, version, jobId, attemptToken, ownerId, fencingToken, extracted, true);
    }

    /**
     * Commit cho worker, bắt buộc source identity bền vững trong ledger.
     * @param tenantId tenant sở hữu
     * @param documentId document sở hữu
     * @param version phiên bản document
     * @param jobId logical job
     * @param attemptToken token của attempt
     * @param ownerId owner hiện hành
     * @param fencingToken fencing counter
     * @param extracted pages đã trích xuất
     */
    public void commitSourceBound(String tenantId, String documentId, int version, String jobId,
            String attemptToken, String ownerId, long fencingToken, List<ExtractedPage> extracted) {
        commitInternal(tenantId, documentId, version, jobId, attemptToken, ownerId, fencingToken, extracted, true);
    }

    private void commitInternal(String tenantId, String documentId, int version, String jobId,
            String attemptToken, String ownerId, long fencingToken, List<ExtractedPage> extracted, boolean requireSource) {
        if (!validIdentity(tenantId, documentId, version, jobId, attemptToken, extracted)) {
            throw new IllegalArgumentException("Invalid extraction commit identity");
        }
        if (ownerId == null || ownerId.isBlank() || fencingToken < 1) {
            throw new IllegalArgumentException("Invalid extraction ownership");
        }
        try {
        transactions.executeWithoutResult(status -> {
            Document guard = new Document("_id", jobId).append("tenantId", tenantId)
                    .append("documentId", documentId).append("documentVersion", version)
                    .append("attemptToken", attemptToken).append("reservationId", attemptToken)
                    .append("ownerId", ownerId).append("fencingToken", fencingToken).append("state", PROCESSING)
                    .append("registration", "D03_REGISTERED").append("commitPhase", "PREPARED")
                    .append("commitOperationId", attemptToken).append("reservationSource", new Document("$type", "object"))
                    .append("$expr", new Document("$gt", List.of("$leaseUntil", "$$NOW")));
            UpdateResult attempt = mongo.updateFirst(new BasicQuery(guard),
                    new Update().set("state", "COMMITTING").currentDate("updatedAt"), ATTEMPTS);
            requireMatched(attempt, "Attempt ownership not confirmed");
            Query document = new Query(Criteria.where("_id").is(documentId).and("tenantId").is(tenantId)
                    .and("documentVersion").is(version).and("status").is(PROCESSING));
            UpdateResult fenced = mongo.updateFirst(document,
                    new Update().inc("extractionRevision", 1).set("pageCount", extracted.size())
                            .currentDate("updatedAt"), DocumentsRepository.DOCUMENTS);
            requireMatched(fenced, "Document lifecycle or version changed");
            Query job = new Query(Criteria.where("_id").is(jobId).and("tenantId").is(tenantId)
                    .and("documentId").is(documentId).and("documentVersion").is(version)
                    .and("status").is(PROCESSING).and("attemptToken").is(attemptToken)
                    .and("ownerId").is(ownerId).and("fencingToken").is(fencingToken));
            UpdateResult jobResult = mongo.updateFirst(job,
                    new Update().inc("extractionRevision", 1).currentDate("updatedAt"), DocumentsRepository.JOBS);
            requireMatched(jobResult, "Job ownership not confirmed");
            pages.replaceInTransaction(tenantId, documentId, version, jobId, attemptToken, extracted);
            Document currentAttempt = mongo.getCollection(ATTEMPTS).find(new Document("_id", jobId)
                    .append("attemptToken", attemptToken).append("state", "COMMITTING")).first();
            if (currentAttempt == null) throw new IllegalStateException("Attempt audit source unavailable");
            Document source = currentAttempt.get("reservationSource", Document.class);
            if (requireSource && source == null) throw new IllegalStateException("Worker audit source required");
            if (source != null) {
                Document identity = new Document("stream", source.getString("stream"))
                        .append("group", source.getString("group")).append("messageId", source.getString("messageId"));
                if (identity.values().stream().anyMatch(value -> !(value instanceof String text) || text.isBlank())) {
                    throw new IllegalStateException("Attempt audit source invalid");
                }
                Document match = new Document("_id", identity).append("tenantId", tenantId)
                        .append("documentId", documentId).append("documentVersion", version).append("jobId", jobId)
                        .append("decision", "OBSERVED")
                        .append("$or", List.of(new Document("reservationId", new Document("$exists", false)),
                                new Document("reservationId", attemptToken)));
                Document audit = new Document("$set", new Document("decision", "EXTRACTION_COMMITTED")
                        .append("reservationId", attemptToken).append("ownerId", ownerId)
                        .append("fencingToken", fencingToken).append("verification", "VERIFIED").append("recordedAt", new java.util.Date()))
                        .append("$setOnInsert", new Document("tenantId", tenantId).append("documentId", documentId)
                                .append("documentVersion", version).append("jobId", jobId));
                mongo.getCollection(AUDIT).updateOne(match, audit,
                        new com.mongodb.client.model.UpdateOptions().upsert(true));
            }
            Query completion = new Query(Criteria.where("_id").is(jobId).and("attemptToken").is(attemptToken)
                    .and("state").is("COMMITTING"));
            requireMatched(mongo.updateFirst(completion, new Update().set("state", "EXTRACTED")
                    .set("commitPhase", "COMMITTED").set("extractionOperationId", attemptToken).set("extractionPageCount", extracted.size())
                    .set("completedAt", Instant.now()), ATTEMPTS), "Attempt completion not confirmed");
        });
        } catch (RuntimeException error) {
            if (hasUnknownCommit(error)) {
                SnapshotState observed = SnapshotState.UNKNOWN;
                try {
                    observed = committedState(tenantId, documentId, version, jobId, attemptToken,
                            ownerId, fencingToken, extracted.size(), requireSource);
                } catch (RuntimeException reconciliationError) {
                    error.addSuppressed(reconciliationError);
                }
                if (observed == SnapshotState.COMMITTED_ELIGIBLE) return;
                if (observed == SnapshotState.COMMITTED_INELIGIBLE) {
                    throw new IllegalStateException("Extraction committed but current result is not verified usable", error);
                }
            }
            throw error;
        }
    }

    /** Kết quả đối soát commit; thiếu chứng cứ không chứng minh rollback. */
    public enum CommitResolution { COMMITTED_ELIGIBLE, COMMITTED_INELIGIBLE, UNKNOWN }

    /**
     * Đối soát operation bằng ledger majority và snapshot, không chạy lại extraction.
     * @param tenant tenant sở hữu
     * @param document document sở hữu
     * @param version phiên bản
     * @param job logical job
     * @param operation reservation và operation identity
     * @param owner worker đã thực hiện
     * @param fence fencing counter
     * @return trạng thái commit đã được chứng minh hoặc UNKNOWN
     */
    public CommitResolution reconcileCommitted(String tenant, String document, int version, String job,
            String operation, String owner, long fence) {
        if (tenant == null || tenant.isBlank() || document == null || document.isBlank() || version <= 0
                || job == null || job.isBlank() || operation == null || operation.isBlank()
                || owner == null || owner.isBlank() || fence < 1) throw new IllegalArgumentException("Invalid reconciliation identity");
        Document query = new Document("_id", job).append("tenantId", tenant).append("documentId", document)
                .append("documentVersion", version).append("reservationId", operation).append("ownerId", owner)
                .append("fencingToken", fence).append("state", "EXTRACTED").append("extractionOperationId", operation);
        Document ledger = mongo.getCollection(ATTEMPTS).withReadConcern(com.mongodb.ReadConcern.MAJORITY).find(query).first();
        if (ledger == null || !(ledger.get("extractionPageCount") instanceof Number count)
                || count.longValue() <= 0 || count.longValue() > Integer.MAX_VALUE) return CommitResolution.UNKNOWN;
        SnapshotState state = committedState(tenant, document, version, job, operation, owner, fence, count.intValue(), true);
        if (state == SnapshotState.COMMITTED_ELIGIBLE) return CommitResolution.COMMITTED_ELIGIBLE;
        if (state == SnapshotState.COMMITTED_INELIGIBLE) return CommitResolution.COMMITTED_INELIGIBLE;
        return CommitResolution.UNKNOWN;
    }

    private boolean hasUnknownCommit(Throwable error) {
        for (Throwable current = error; current != null; current = current.getCause()) {
            if (current instanceof MongoException mongoError
                    && mongoError.hasErrorLabel("UnknownTransactionCommitResult")) return true;
        }
        return false;
    }

    private SnapshotState committedState(String tenant, String document, int version, String job,
            String operation, String owner, long fence, int pageCount, boolean requireSource) {
        Document attempt = new Document("_id", job).append("tenantId", tenant).append("documentId", document)
                .append("documentVersion", version).append("reservationId", operation)
                .append("ownerId", owner).append("fencingToken", fence).append("state", "EXTRACTED")
                .append("extractionOperationId", operation).append("extractionPageCount", pageCount);
        Document doc = new Document("_id", document).append("tenantId", tenant).append("documentVersion", version)
                .append("status", PROCESSING).append("pageCount", pageCount);
        Document jobGuard = new Document("_id", job).append("tenantId", tenant).append("documentId", document)
                .append("documentVersion", version).append("status", PROCESSING).append("attemptToken", operation)
                .append("ownerId", owner).append("fencingToken", fence);
        Document pageGuard = new Document("tenantId", tenant).append("documentId", document)
                .append("documentVersion", version).append("jobId", job).append("extractionOperationId", operation);
        Document scope = new Document("tenantId", tenant).append("documentId", document)
                .append("documentVersion", version);
        return ConsistentSnapshot.read(mongo, (db, session) -> {
            Document recorded = db.getCollection(ATTEMPTS).find(session, attempt).first();
            if (recorded == null) return SnapshotState.UNKNOWN;
            Document source = recorded.get("reservationSource", Document.class);
            if (requireSource && source == null) return SnapshotState.UNKNOWN;
            if (source != null) {
                Document identity = new Document("stream", source.getString("stream"))
                        .append("group", source.getString("group")).append("messageId", source.getString("messageId"));
                Document audit = new Document("_id", identity).append("tenantId", tenant).append("documentId", document)
                        .append("documentVersion", version).append("jobId", job).append("reservationId", operation)
                        .append("ownerId", owner).append("fencingToken", fence).append("decision", "EXTRACTION_COMMITTED");
                if (db.getCollection(AUDIT).find(session, audit).first() == null) return SnapshotState.UNKNOWN;
            }
            boolean eligible = db.getCollection(DocumentsRepository.DOCUMENTS).find(session, doc).first() != null
                    && db.getCollection(DocumentsRepository.JOBS).find(session, jobGuard).first() != null
                    && db.getCollection(ExtractedPagesRepository.COLLECTION).countDocuments(session, pageGuard) == pageCount
                    && db.getCollection(ExtractedPagesRepository.COLLECTION).countDocuments(session, scope) == pageCount;
            return eligible ? SnapshotState.COMMITTED_ELIGIBLE : SnapshotState.COMMITTED_INELIGIBLE;
        });
    }

    private enum SnapshotState { UNKNOWN, COMMITTED_ELIGIBLE, COMMITTED_INELIGIBLE }

    private boolean validIdentity(String tenant, String document, int version, String job,
            String token, List<ExtractedPage> extracted) {
        return tenant != null && !tenant.isBlank() && document != null && !document.isBlank()
                && version > 0 && job != null && !job.isBlank() && token != null && !token.isBlank()
                && extracted != null && !extracted.isEmpty();
    }

    private void requireMatched(UpdateResult result, String message) {
        if (!result.wasAcknowledged() || result.getMatchedCount() != 1) {
            throw new IllegalStateException(message);
        }
    }
}
