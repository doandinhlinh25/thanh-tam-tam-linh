package com.linh.document.services.extraction.impl;

import com.linh.document.repository.DocumentsRepository;
import com.linh.document.repository.ExtractionAttemptsRepository;
import com.mongodb.client.model.FindOneAndUpdateOptions;
import com.mongodb.client.model.ReturnDocument;
import com.mongodb.MongoException;
import java.util.List;
import java.util.Optional;
import org.bson.Document;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.data.mongodb.core.query.Update;
import org.springframework.stereotype.Service;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.transaction.support.TransactionTemplate;

/** Cấp quyền extraction theo logical job bằng MongoDB transaction. */
@Service
public class ExtractionReservationService {
    private static final int POLICY_MAX_ATTEMPTS = 5;
    private static final List<Integer> RETRY_DELAY_FACTORS = List.of(1, 3, 6, 12, 12);
    private static final int MAX_RETRY_DELAY_FACTOR = 12;
    @Value("${document.extraction.initial-retry-delay-ms:5000}")
    private long initialRetryDelayMs = 5000L;
    private final MongoTemplate mongo;
    private final TransactionTemplate transactions;
    @Value("${document.extraction.transaction-retries:3}")
    private int transactionRetries = 3;
    @Value("${document.extraction.transaction-retry-backoff-ms:25}")
    private long transactionRetryBackoffMs = 25;

    /** @param mongo Document database
     * @param transactions transaction manager của Document */
    public ExtractionReservationService(MongoTemplate mongo, TransactionTemplate transactions) {
        this.mongo = mongo;
        this.transactions = transactions;
    }

    /**
     * Cấp một attempt cho registration đã có; ID phải được giữ ổn định khi đối soát commit.
     * @param tenant tenant đã xác minh
     * @param document document đã xác minh
     * @param version phiên bản hiện hành
     * @param job logical job
     * @param owner worker sở hữu
     * @param reservationId ID duy nhất do caller giữ ổn định
     * @param leaseMillis thời hạn quyền sở hữu
     * @param retryDelayMillis thời gian chờ tối thiểu sau lease trước takeover
     * @param maxAttempts giới hạn attempt được cấu hình
     * @return attempt đã cấp hoặc rỗng nếu không đủ điều kiện
     */
    public Optional<Document> reserve(String tenant, String document, int version, String job,
            String owner, String reservationId, long leaseMillis, long retryDelayMillis, int maxAttempts) {
        return reserveInternal(tenant, document, version, job, owner, reservationId,
                leaseMillis, retryDelayMillis, maxAttempts, null, false);
    }

    /**
     * Cấp reservation và lưu identity của source cùng transaction.
     * @param tenant tenant đã xác minh
     * @param document document đã xác minh
     * @param version phiên bản document
     * @param job logical job
     * @param owner worker sở hữu
     * @param reservationId identity reservation ổn định
     * @param leaseMillis thời hạn quyền sở hữu
     * @param retryDelayMillis thời gian chờ takeover
     * @param maxAttempts giới hạn attempt
     * @param stream source stream
     * @param group source group
     * @param messageId source message
     * @return reservation được cấp hoặc rỗng
     */
    public Optional<Document> reserveWithSource(String tenant, String document, int version, String job,
            String owner, String reservationId, long leaseMillis, long retryDelayMillis, int maxAttempts,
            String stream, String group, String messageId) {
        if (stream == null || stream.isBlank() || group == null || group.isBlank()
                || messageId == null || messageId.isBlank()) throw new IllegalArgumentException("Invalid source identity");
        return reserveInternal(tenant, document, version, job, owner, reservationId, leaseMillis,
                retryDelayMillis, maxAttempts, new Document("stream", stream).append("group", group).append("messageId", messageId), false);
    }

    /**
     * Cấp reservation cho đúng attempt PREPARED, có ràng buộc source.
     * @param tenant tenant đã xác minh
     * @param document document đã xác minh
     * @param version phiên bản document
     * @param job logical job
     * @param owner worker sở hữu
     * @param reservationId identity của attempt PREPARED
     * @param leaseMillis thời hạn lease
     * @param retryDelayMillis delay cơ sở
     * @param maxAttempts giới hạn attempt
     * @param stream source stream
     * @param group source consumer group
     * @param messageId source message
     * @return reservation hiện hành nếu đủ điều kiện
     */
    public Optional<Document> reservePreparedWithSource(String tenant, String document, int version, String job,
            String owner, String reservationId, long leaseMillis, long retryDelayMillis, int maxAttempts,
            String stream, String group, String messageId) {
        if (stream == null || stream.isBlank() || group == null || group.isBlank()
                || messageId == null || messageId.isBlank()) throw new IllegalArgumentException("Invalid source identity");
        return reserveInternal(tenant, document, version, job, owner, reservationId, leaseMillis,
                retryDelayMillis, maxAttempts, new Document("stream", stream).append("group", group).append("messageId", messageId), true);
    }

    private Optional<Document> reserveInternal(String tenant, String document, int version, String job,
            String owner, String reservationId, long leaseMillis, long retryDelayMillis, int maxAttempts, Document source,
            boolean preparedRequired) {
        if (!valid(tenant, document, version, job, owner, reservationId, leaseMillis, maxAttempts)
                || retryDelayMillis < 0) {
            throw new IllegalArgumentException("Invalid extraction reservation");
        }
        Math.addExact(leaseMillis, Math.multiplyExact(retryDelayMillis, MAX_RETRY_DELAY_FACTOR));
        if (transactionRetries < 0 || transactionRetryBackoffMs <= 0) {
            throw new IllegalStateException("Invalid transaction retry configuration");
        }
        int retries = 0;
        while (true) {
            try {
                return reserveOnce(tenant, document, version, job, owner, reservationId,
                        leaseMillis, retryDelayMillis, maxAttempts, source, preparedRequired);
            } catch (RuntimeException error) {
                if (hasLabel(error, "UnknownTransactionCommitResult")) {
                    try {
                        Optional<Document> confirmed = confirmedCurrent(tenant, document, version, job,
                                owner, reservationId);
                        if (confirmed.isPresent()) return confirmed;
                    } catch (RuntimeException reconciliationError) {
                        error.addSuppressed(reconciliationError);
                    }
                    throw error;
                }
                if (!hasLabel(error, "TransientTransactionError") || retries >= transactionRetries) {
                    throw error;
                }
                retries++;
                try {
                    Thread.sleep(Math.multiplyExact(transactionRetryBackoffMs, retries));
                } catch (InterruptedException interrupted) {
                    Thread.currentThread().interrupt();
                    error.addSuppressed(interrupted);
                    throw error;
                }
            }
        }
    }

    private Optional<Document> confirmedCurrent(String tenant, String document, int version, String job,
            String owner, String reservationId) {
        Document guard = new Document("_id", job).append("tenantId", tenant)
                .append("documentId", document).append("documentVersion", version)
                .append("registration", "D03_REGISTERED").append("reservationId", reservationId)
                .append("attemptToken", reservationId).append("ownerId", owner).append("state", "PROCESSING")
                .append("reservationHistory", new Document("$elemMatch",
                        new Document("reservationId", reservationId).append("ownerId", owner)))
                .append("$expr", new Document("$gt", List.of("$leaseUntil", "$$NOW")));
        Document documentGuard = new Document("_id", document).append("tenantId", tenant)
                .append("documentVersion", version).append("status", "PROCESSING");
        return ConsistentSnapshot.read(mongo, (db, session) -> {
            Document ledger = db.getCollection(ExtractionAttemptsRepository.COLLECTION).find(session, guard).first();
            if (ledger == null || !(ledger.get("fencingToken") instanceof Number)) return Optional.empty();
            Document jobGuard = new Document("_id", job).append("tenantId", tenant).append("documentId", document)
                    .append("documentVersion", version).append("status", "PROCESSING")
                    .append("attemptToken", reservationId).append("ownerId", owner)
                    .append("fencingToken", ledger.get("fencingToken"));
            if (db.getCollection(DocumentsRepository.DOCUMENTS).find(session, documentGuard).first() == null
                    || db.getCollection(DocumentsRepository.JOBS).find(session, jobGuard).first() == null) return Optional.empty();
            return Optional.of(ledger);
        });
    }

    private Optional<Document> reserveOnce(String tenant, String document, int version, String job,
            String owner, String reservationId, long leaseMillis, long retryDelayMillis, int maxAttempts, Document source,
            boolean preparedRequired) {
        return Optional.ofNullable(transactions.execute(status -> {
            var authority = new com.linh.document.repository.IngestionAuthorityRepository(mongo)
                    .guard(tenant, document, version, job);
            if (authority != com.linh.document.repository.IngestionAuthorityRepository.Authority.D03) {
                Document registered = new Document("_id", job).append("tenantId", tenant).append("documentId", document)
                        .append("documentVersion", version).append("registration", "D03_REGISTERED");
                if (mongo.getCollection(ExtractionAttemptsRepository.COLLECTION).find(registered).first() != null) {
                    throw new IllegalStateException("Reservation authority requires reconciliation");
                }
                return null;
            }
            Document identity = new Document("_id", job).append("tenantId", tenant)
                    .append("documentId", document).append("documentVersion", version)
                    .append("registration", "D03_REGISTERED");
            Document sameReservation = new Document(identity).append("reservationId", reservationId)
                    .append("ownerId", owner).append("state", "PROCESSING")
                    .append("$expr", new Document("$gt", List.of("$leaseUntil", "$$NOW")));
            Document existing = mongo.getCollection(ExtractionAttemptsRepository.COLLECTION).find(sameReservation).first();
            if (existing != null) {
                if (preparedRequired ? !reservationId.equals(existing.getString("preparedAttemptId"))
                        : existing.containsKey("preparedAttemptId")) return null;
                if ("PREPARED".equals(existing.getString("commitPhase"))) return null;
                if (source != null && !source.equals(existing.get("reservationSource"))) {
                    throw new IllegalStateException("Reservation source requires reconciliation");
                }
                Query currentDocument = new Query(Criteria.where("_id").is(document).and("tenantId").is(tenant)
                        .and("documentVersion").is(version).and("status").is("PROCESSING"));
                Query currentJob = new Query(Criteria.where("_id").is(job).and("tenantId").is(tenant)
                        .and("documentId").is(document).and("documentVersion").is(version)
                        .and("status").is("PROCESSING").and("attemptToken").is(reservationId)
                        .and("ownerId").is(owner).and("fencingToken").is(existing.get("fencingToken")));
                if (!mongo.exists(currentDocument, DocumentsRepository.DOCUMENTS)
                        || !mongo.exists(currentJob, DocumentsRepository.JOBS)) {
                    throw new IllegalStateException("Reservation lifecycle requires reconciliation");
                }
                return existing;
            }
            if (preparedRequired) {
                Document publication = new Document("_id", job).append("tenantId", tenant)
                        .append("documentId", document).append("documentVersion", version)
                        .append("preparedAttemptId", reservationId).append("retryPublicationId", reservationId)
                        .append("retryPublicationState", "CONFIRMED");
                if (mongo.getCollection(DocumentsRepository.INGESTION_INTENTS).find(publication).first() == null) return null;
            }
            Document previous = mongo.getCollection(ExtractionAttemptsRepository.COLLECTION)
                    .find(new Document(identity).append("reservationHistory.reservationId", reservationId)).first();
            if (previous != null) throw new IllegalStateException("Reservation requires reconciliation");
            Document eligible = new Document(identity).append("commitPhase", new Document("$ne", "PREPARED"))
                    .append("attemptCount", new Document("$lt", maxAttempts))
                    .append("preparedAttemptId", preparedRequired ? reservationId : new Document("$exists", false))
                    .append("reservationId", new Document("$ne", reservationId))
                    .append("$or", List.of(new Document("state", "REGISTERED"),
                            new Document("state", "RETRY_WAIT").append("$expr", new Document("$lte", List.of("$nextEligibleAt", "$$NOW"))),
                            new Document("state", "PROCESSING").append("$expr", new Document("$and", List.of(
                                    new Document("$lte", List.of("$leaseUntil", "$$NOW")),
                                    new Document("$lte", List.of("$nextEligibleAt", "$$NOW")))))));
            Document fields = new Document("attemptCount", new Document("$add", List.of("$attemptCount", 1)))
                    .append("fencingToken", new Document("$add", List.of("$fencingToken", 1)))
                    .append("attemptToken", reservationId).append("reservationId", reservationId)
                    .append("ownerId", owner).append("state", "PROCESSING")
                    .append("reservationSource", new Document("$literal", source))
                    .append("leaseUntil", new Document("$dateAdd", new Document("startDate", "$$NOW")
                            .append("unit", "millisecond").append("amount", leaseMillis)))
                    .append("nextEligibleAt", new Document("$dateAdd", new Document("startDate", "$$NOW")
                            .append("unit", "millisecond").append("amount", retryDeadlineAmount(leaseMillis, retryDelayMillis, "$attemptCount"))))
                    .append("reservationHistory", new Document("$concatArrays", List.of(
                            new Document("$ifNull", List.of("$reservationHistory", List.of())),
                            List.of(new Document("reservationId", reservationId).append("ownerId", owner)
                                    .append("attemptCount", new Document("$add", List.of("$attemptCount", 1)))
                                    .append("fencingToken", new Document("$add", List.of("$fencingToken", 1)))
                                    .append("source", new Document("$literal", source))
                                    .append("reservedAt", "$$NOW")))))
                    .append("updatedAt", "$$NOW");
            Document reserved = mongo.getCollection(ExtractionAttemptsRepository.COLLECTION).findOneAndUpdate(
                    eligible, List.of(new Document("$set", fields)),
                    new FindOneAndUpdateOptions().returnDocument(ReturnDocument.AFTER));
            if (reserved == null) return null;
            if (reservationId.equals(reserved.getString("preparedAttemptId"))) {
                Query prepared = Query.query(Criteria.where("_id").is(reservationId).and("tenantId").is(tenant)
                        .and("documentId").is(document).and("documentVersion").is(version).and("jobId").is(job)
                        .and("authority").is("D03_REGISTERED").and("status").is("PREPARED"));
                if (mongo.updateFirst(prepared, new Update().set("status", "PROCESSING")
                        .set("ownerId", owner).set("fencingToken", reserved.get("fencingToken")),
                        "ingestion_attempts").getMatchedCount() != 1) {
                    throw new IllegalStateException("Prepared attempt requires reconciliation");
                }
            }
            List<String> reservableLifecycle = preparedRequired
                    ? List.of("QUEUED", "PROCESSING", "RETRY_PENDING") : List.of("QUEUED", "PROCESSING");
            Query doc = new Query(Criteria.where("_id").is(document).and("tenantId").is(tenant)
                    .and("documentVersion").is(version).and("status").in(reservableLifecycle));
            if (mongo.updateFirst(doc, new Update().set("status", "PROCESSING").inc("extractionRevision", 1),
                    DocumentsRepository.DOCUMENTS).getMatchedCount() != 1) {
                throw new IllegalStateException("Document lifecycle not eligible");
            }
            Query jobQuery = new Query(Criteria.where("_id").is(job).and("tenantId").is(tenant)
                    .and("documentId").is(document).and("documentVersion").is(version)
                    .and("status").in(reservableLifecycle));
            if (mongo.updateFirst(jobQuery, new Update().set("status", "PROCESSING")
                    .set("attemptToken", reservationId).set("ownerId", owner)
                    .set("fencingToken", reserved.get("fencingToken"))
                    .inc("extractionRevision", 1), DocumentsRepository.JOBS)
                    .getMatchedCount() != 1) {
                throw new IllegalStateException("Job lifecycle not eligible");
            }
            if (source != null) {
                Document sourceId = new Document("stream", source.getString("stream"))
                        .append("group", source.getString("group")).append("messageId", source.getString("messageId"));
                Document match = new Document("_id", sourceId).append("tenantId", tenant)
                        .append("documentId", document).append("documentVersion", version).append("jobId", job)
                        .append("decision", "OBSERVED");
                Document observation = new Document("namespace", "document-service").append("tenantId", tenant)
                        .append("documentId", document).append("documentVersion", version).append("jobId", job)
                        .append("decision", "OBSERVED")
                        .append("observedAt", new java.util.Date());
                mongo.getCollection("extraction_message_audit").updateOne(match,
                        new Document("$setOnInsert", observation).append("$set", new Document("reservationId", reservationId)),
                        new com.mongodb.client.model.UpdateOptions().upsert(true));
            }
            return reserved;
        }));
    }

    /**
     * Đối soát một reservation bằng majority read; không có bằng chứng không chứng minh rollback.
     * @param tenant tenant của logical job
     * @param document document của logical job
     * @param version phiên bản document
     * @param job logical job
     * @param owner owner đã yêu cầu reservation
     * @param reservationId định danh reservation bất biến
     * @return CURRENT nếu còn quyền, SUPERSEDED nếu đã lưu nhưng không còn quyền, UNKNOWN nếu chưa đủ bằng chứng
     */
    public ReservationResolution reconcile(String tenant, String document, int version, String job,
            String owner, String reservationId) {
        if (!valid(tenant, document, version, job, owner, reservationId, 1, 1)) {
            throw new IllegalArgumentException("Invalid reservation identity");
        }
        Document identity = new Document("_id", job).append("tenantId", tenant)
                .append("documentId", document).append("documentVersion", version)
                .append("reservationHistory", new Document("$elemMatch",
                        new Document("reservationId", reservationId).append("ownerId", owner)));
        Document current = new Document(identity).append("reservationId", reservationId)
                .append("ownerId", owner).append("state", "PROCESSING")
                .append("$expr", new Document("$gt", List.of("$leaseUntil", "$$NOW")));
        return ConsistentSnapshot.read(mongo, (db, session) -> {
            var collection = db.getCollection(ExtractionAttemptsRepository.COLLECTION);
            Document history = collection.find(session, identity).first();
            if (history == null) return ReservationResolution.UNKNOWN;
            if ("PREPARED".equals(history.getString("commitPhase"))
                    && reservationId.equals(history.getString("reservationId"))
                    && owner.equals(history.getString("ownerId"))) return ReservationResolution.UNKNOWN;
            Document ledger = collection.find(session, current).first();
            if (ledger == null || !(ledger.get("fencingToken") instanceof Number)) return ReservationResolution.SUPERSEDED;
            if ("PREPARED".equals(ledger.getString("commitPhase"))) return ReservationResolution.UNKNOWN;
            Document documentGuard = new Document("_id", document).append("tenantId", tenant)
                    .append("documentVersion", version).append("status", "PROCESSING");
            Document jobGuard = new Document("_id", job).append("tenantId", tenant).append("documentId", document)
                    .append("documentVersion", version).append("status", "PROCESSING")
                    .append("attemptToken", reservationId).append("ownerId", owner)
                    .append("fencingToken", ledger.get("fencingToken"));
            return db.getCollection(DocumentsRepository.DOCUMENTS).find(session, documentGuard).first() != null
                    && db.getCollection(DocumentsRepository.JOBS).find(session, jobGuard).first() != null
                    ? ReservationResolution.CURRENT : ReservationResolution.SUPERSEDED;
        });
    }

    /**
     * Lưu ý định commit trước transaction pages; outcome chưa rõ sẽ chặn attempt mới.
     * @param tenant tenant sở hữu
     * @param document document sở hữu
     * @param version phiên bản document
     * @param job logical job
     * @param owner owner hiện hành
     * @param reservationId token hiện hành
     * @param fence fencing counter
     * @return true nếu intent được ghi với ownership và lifecycle hợp lệ
     */
    public boolean prepareCommit(String tenant, String document, int version, String job,
            String owner, String reservationId, long fence) {
        if (!valid(tenant, document, version, job, owner, reservationId, 1, 1) || fence < 1) {
            throw new IllegalArgumentException("Invalid commit intent identity");
        }
        Boolean prepared = transactions.execute(status -> {
            Document filter = new Document("_id", job).append("tenantId", tenant).append("documentId", document)
                    .append("documentVersion", version).append("registration", "D03_REGISTERED")
                    .append("state", "PROCESSING").append("reservationId", reservationId).append("attemptToken", reservationId)
                    .append("ownerId", owner).append("fencingToken", fence)
                    .append("reservationSource", new Document("$type", "object"))
                    .append("commitPhase", new Document("$ne", "PREPARED"))
                    .append("$expr", new Document("$gt", List.of("$leaseUntil", "$$NOW")));
            var result = mongo.updateFirst(new org.springframework.data.mongodb.core.query.BasicQuery(filter),
                    new Update().set("commitPhase", "PREPARED").set("commitOperationId", reservationId)
                            .currentDate("commitPreparedAt"), ExtractionAttemptsRepository.COLLECTION);
            if (!result.wasAcknowledged() || result.getMatchedCount() != 1) return false;
            Query doc = new Query(Criteria.where("_id").is(document).and("tenantId").is(tenant)
                    .and("documentVersion").is(version).and("status").is("PROCESSING"));
            Query jobGuard = new Query(Criteria.where("_id").is(job).and("tenantId").is(tenant)
                    .and("documentId").is(document).and("documentVersion").is(version).and("status").is("PROCESSING")
                    .and("attemptToken").is(reservationId).and("ownerId").is(owner).and("fencingToken").is(fence));
            if (mongo.updateFirst(doc, new Update().inc("extractionRevision", 1), DocumentsRepository.DOCUMENTS).getMatchedCount() != 1
                    || mongo.updateFirst(jobGuard, new Update().inc("extractionRevision", 1), DocumentsRepository.JOBS).getMatchedCount() != 1) {
                throw new IllegalStateException("Commit intent lifecycle requires reconciliation");
            }
            return true;
        });
        return Boolean.TRUE.equals(prepared);
    }

    /**
     * Fence một intent PREPARED hết lease bằng transaction cạnh tranh trên chính ledger của commit.
     * Không suy ra rollback và không cấp attempt mới; điều kiện retry vẫn được giữ nguyên.
     * @param tenant tenant sở hữu
     * @param document document sở hữu
     * @param version phiên bản document
     * @param job logical job
     * @param owner owner cũ
     * @param reservationId operation identity
     * @param fence fencing counter cũ
     * @param source source identity đã lưu
     * @return true nếu operation cũ đã bị fence; false nếu cần đối soát tiếp
     */
    public boolean fenceExpiredPrepared(String tenant, String document, int version, String job,
            String owner, String reservationId, long fence, Document source) {
        if (!valid(tenant, document, version, job, owner, reservationId, 1, 1) || fence < 1
                || source == null || source.getString("stream") == null || source.getString("group") == null
                || source.getString("messageId") == null) throw new IllegalArgumentException("Invalid recovery identity");
        Document identity = new Document("_id", job).append("tenantId", tenant).append("documentId", document)
                .append("documentVersion", version).append("registration", "D03_REGISTERED")
                .append("state", "PROCESSING").append("reservationId", reservationId).append("attemptToken", reservationId)
                .append("ownerId", owner).append("fencingToken", fence).append("reservationSource", source)
                .append("commitPhase", "PREPARED").append("commitOperationId", reservationId);
        Document current = mongo.getCollection(ExtractionAttemptsRepository.COLLECTION).find(identity).first();
        if (current == null) return false;
        Object count = current.get("attemptCount");
        if (!(count instanceof Number number) || number.intValue() < 1 || number.intValue() > POLICY_MAX_ATTEMPTS) return false;
        if (number.intValue() == POLICY_MAX_ATTEMPTS) {
            return decideTerminalExtractionFailure(current, "RETRY_EXHAUSTED", true, true);
        }
        Boolean fenced = transactions.execute(status -> {
            Document filter = new Document(identity)
                    .append("attemptCount", new Document("$gte", 1).append("$lt", POLICY_MAX_ATTEMPTS))
                    .append("leaseUntil", new Document("$type", "date"))
                    .append("$expr", new Document("$lte", List.of("$leaseUntil", "$$NOW")));
            var result = mongo.updateFirst(new org.springframework.data.mongodb.core.query.BasicQuery(filter),
                    new Update().set("commitPhase", "FENCED").set("state", "RETRY_WAIT")
                            .set("retryFailureReason", "WORKER_LEASE_EXPIRED")
                            .set("retryFailureReservationId", reservationId)
                            .set("retryFailureFencingToken", fence)
                            .currentDate("retryDecisionAt").currentDate("commitFencedAt"),
                    ExtractionAttemptsRepository.COLLECTION);
            if (!result.wasAcknowledged() || result.getMatchedCount() != 1) return false;
            Document fencedLedger = mongo.getCollection(ExtractionAttemptsRepository.COLLECTION).find(new Document("_id", job)).first();
            if (fencedLedger != null && reservationId.equals(fencedLedger.getString("preparedAttemptId"))) {
                Query priorAttempt = Query.query(Criteria.where("_id").is(reservationId).and("tenantId").is(tenant)
                        .and("documentId").is(document).and("documentVersion").is(version).and("jobId").is(job)
                        .and("authority").is("D03_REGISTERED").and("status").is("PROCESSING")
                        .and("ownerId").is(owner).and("fencingToken").is(fence));
                if (mongo.updateFirst(priorAttempt, new Update().set("status", "FAILED")
                        .set("failureCode", "WORKER_LEASE_EXPIRED").currentDate("finishedAt"), "ingestion_attempts")
                        .getMatchedCount() != 1) throw new IllegalStateException("Fenced attempt projection requires reconciliation");
            }
            Query doc = new Query(Criteria.where("_id").is(document).and("tenantId").is(tenant)
                    .and("documentVersion").is(version).and("status").is("PROCESSING"));
            Query jobGuard = new Query(Criteria.where("_id").is(job).and("tenantId").is(tenant)
                    .and("documentId").is(document).and("documentVersion").is(version).and("status").is("PROCESSING")
                    .and("attemptToken").is(reservationId).and("ownerId").is(owner).and("fencingToken").is(fence));
            if (mongo.updateFirst(doc, new Update().inc("extractionRevision", 1), DocumentsRepository.DOCUMENTS).getMatchedCount() != 1
                    || mongo.updateFirst(jobGuard, new Update().inc("extractionRevision", 1), DocumentsRepository.JOBS).getMatchedCount() != 1) {
                throw new IllegalStateException("Recovery lifecycle requires reconciliation");
            }
            Document auditFilter = new Document("_id", source).append("tenantId", tenant).append("documentId", document)
                    .append("documentVersion", version).append("jobId", job).append("reservationId", reservationId)
                    .append("decision", "OBSERVED");
            Document decision = new Document("reason", "WORKER_LEASE_EXPIRED").append("reservationId", reservationId)
                    .append("ownerId", owner).append("fencingToken", fence).append("outcome", "RETRY_WAIT")
                    .append("at", fencedLedger.getDate("retryDecisionAt"));
            var audit = mongo.getCollection("extraction_message_audit").updateOne(auditFilter,
                    new Document("$addToSet", new Document("unresolvedReasons",
                            new Document("$each", List.of("OPERATION_FENCED", "WORKER_LEASE_EXPIRED")))
                            .append("retryDecisions", decision))
                            .append("$set", new Document("retryDecision", decision))
                            .append("$currentDate", new Document("lastUnresolvedAt", true)));
            if (!audit.wasAcknowledged() || audit.getMatchedCount() != 1) throw new IllegalStateException("Recovery audit unavailable");
            return true;
        });
        return Boolean.TRUE.equals(fenced);
    }

    /**
     * Ghi quyết định retry cho lỗi kết nối storage đã xác minh trước khi prepare commit.
     * Ledger, lifecycle guard và source audit được cập nhật trong cùng transaction.
     */
    boolean decideStorageConnectionRetry(Document attempt) {
        return decideRetry(attempt, false);
    }

    /** Fence an expired reservation before commit preparation, preserving the execution budget.
     * @param attempt majority-read ledger identity
     * @return true when a retry or terminal decision was durably recorded
     */
    public boolean recoverExpiredUnprepared(Document attempt) {
        Object count = attempt.get("attemptCount");
        if (!(count instanceof Number number) || number.intValue() < 1 || number.intValue() > POLICY_MAX_ATTEMPTS) return false;
        return number.intValue() == POLICY_MAX_ATTEMPTS
                ? decideTerminalExtractionFailure(attempt, "RETRY_EXHAUSTED", true) : decideRetry(attempt, true);
    }

    private boolean decideRetry(Document attempt, boolean expired) {
        String reason = expired ? "WORKER_LEASE_EXPIRED" : "STORAGE_CONNECTION_UNAVAILABLE";
        String tenant = attempt.getString("tenantId");
        String document = attempt.getString("documentId");
        String job = attempt.getString("_id");
        String owner = attempt.getString("ownerId");
        String reservationId = attempt.getString("reservationId");
        Integer version = attempt.getInteger("documentVersion");
        Object fencing = attempt.get("fencingToken");
        Document source = attempt.get("reservationSource", Document.class);
        if (version == null || !(fencing instanceof Number) || source == null
                || source.getString("stream") == null || source.getString("group") == null
                || source.getString("messageId") == null
                || !valid(tenant, document, version, job, owner, reservationId, 1, 1)) {
            throw new IllegalArgumentException("Invalid retry decision identity");
        }
        if (initialRetryDelayMs < 0) throw new IllegalStateException("Invalid retry delay configuration");
        Math.multiplyExact(initialRetryDelayMs, MAX_RETRY_DELAY_FACTOR);
        long fence = ((Number) fencing).longValue();
        if (fence < 1) throw new IllegalArgumentException("Invalid retry fencing token");
        Boolean decided = transactions.execute(status -> {
            Document filter = new Document("_id", job).append("tenantId", tenant).append("documentId", document)
                    .append("documentVersion", version).append("registration", "D03_REGISTERED")
                    .append("state", "PROCESSING").append("reservationId", reservationId).append("attemptToken", reservationId)
                    .append("ownerId", owner).append("fencingToken", fence).append("reservationSource", source)
                    .append("attemptCount", new Document("$gte", 1).append("$lt", POLICY_MAX_ATTEMPTS))
                    .append("$or", List.of(new Document("commitPhase", new Document("$exists", false)),
                            new Document("commitPhase", "FENCED")))
                    .append("$expr", expired ? new Document("$and", List.of(
                            new Document("$lte", List.of("$leaseUntil", "$$NOW")),
                            new Document("$lte", List.of("$nextEligibleAt", "$$NOW"))))
                            : new Document("$gt", List.of("$leaseUntil", "$$NOW")));
            Document fields = new Document("state", "RETRY_WAIT").append("commitPhase", "FENCED")
                    .append("commitOperationId", new Document("$literal", reservationId))
                    .append("retryFailureReason", reason)
                    .append("retryFailureReservationId", new Document("$literal", reservationId))
                    .append("retryFailureFencingToken", fence).append("retryDecisionAt", "$$NOW")
                    .append("nextEligibleAt", new Document("$dateAdd", new Document("startDate", "$$NOW")
                            .append("unit", "millisecond").append("amount", retryDeadlineAmount(0, initialRetryDelayMs,
                                    new Document("$subtract", List.of("$attemptCount", 1))))));
            Document ledger = mongo.getCollection(ExtractionAttemptsRepository.COLLECTION).findOneAndUpdate(filter,
                    List.of(new Document("$set", fields)), new FindOneAndUpdateOptions().returnDocument(ReturnDocument.AFTER));
            if (ledger == null) return false;
            if (reservationId.equals(ledger.getString("preparedAttemptId"))) {
                Query projection = Query.query(Criteria.where("_id").is(reservationId).and("tenantId").is(tenant)
                        .and("documentId").is(document).and("documentVersion").is(version).and("jobId").is(job)
                        .and("authority").is("D03_REGISTERED").and("status").is("PROCESSING")
                        .and("ownerId").is(owner).and("fencingToken").is(fence));
                if (mongo.updateFirst(projection, new Update().set("status", "FAILED")
                        .set("failureCode", reason).currentDate("finishedAt"), "ingestion_attempts")
                        .getMatchedCount() != 1) throw new IllegalStateException("Retry attempt projection requires reconciliation");
            }
            Query doc = Query.query(Criteria.where("_id").is(document).and("tenantId").is(tenant)
                    .and("documentVersion").is(version).and("status").is("PROCESSING"));
            Query jobGuard = Query.query(Criteria.where("_id").is(job).and("tenantId").is(tenant)
                    .and("documentId").is(document).and("documentVersion").is(version).and("status").is("PROCESSING")
                    .and("attemptToken").is(reservationId).and("ownerId").is(owner).and("fencingToken").is(fence));
            if (mongo.updateFirst(doc, new Update().inc("extractionRevision", 1), DocumentsRepository.DOCUMENTS).getMatchedCount() != 1
                    || mongo.updateFirst(jobGuard, new Update().inc("extractionRevision", 1), DocumentsRepository.JOBS).getMatchedCount() != 1) {
                throw new IllegalStateException("Retry lifecycle requires reconciliation");
            }
            Document auditFilter = new Document("_id", source).append("tenantId", tenant).append("documentId", document)
                    .append("documentVersion", version).append("jobId", job).append("reservationId", reservationId)
                    .append("decision", "OBSERVED");
            Document decision = new Document("reason", reason).append("reservationId", reservationId)
                    .append("ownerId", owner).append("fencingToken", fence).append("outcome", "RETRY_WAIT")
                    .append("at", ledger.getDate("retryDecisionAt"));
            var audit = mongo.getCollection("extraction_message_audit").updateOne(auditFilter,
                    new Document("$addToSet", new Document("unresolvedReasons", reason)
                            .append("retryDecisions", decision))
                            .append("$set", new Document("retryDecision", decision))
                            .append("$currentDate", new Document("retryDecisionAt", true)));
            if (!audit.wasAcknowledged() || audit.getMatchedCount() != 1) throw new IllegalStateException("Retry audit requires reconciliation");
            return true;
        });
        return Boolean.TRUE.equals(decided);
    }

    /** Persist a fenced permanent extraction decision and its terminal publication obligation atomically. */
    boolean decideTerminalExtractionFailure(Document attempt, String reason) {
        return decideTerminalExtractionFailure(attempt, reason, false);
    }

    private boolean decideTerminalExtractionFailure(Document attempt, String reason, boolean expired) {
        return decideTerminalExtractionFailure(attempt, reason, expired, false);
    }

    private boolean decideTerminalExtractionFailure(Document attempt, String reason, boolean expired, boolean preparedExpired) {
        if (!List.of("PDF_INVALID", "PDF_NO_TEXT", "CHECKSUM_MISMATCH", "RETRY_EXHAUSTED").contains(reason)) {
            throw new IllegalArgumentException("Invalid terminal extraction reason");
        }
        String tenant = attempt.getString("tenantId");
        String document = attempt.getString("documentId");
        String job = attempt.getString("_id");
        String owner = attempt.getString("ownerId");
        String reservation = attempt.getString("reservationId");
        Integer version = attempt.getInteger("documentVersion");
        Object fencing = attempt.get("fencingToken");
        Document source = attempt.get("reservationSource", Document.class);
        if (version == null || !(fencing instanceof Number) || source == null
                || !valid(tenant, document, version, job, owner, reservation, 1, 1)
                || source.getString("stream") == null || source.getString("group") == null
                || source.getString("messageId") == null) throw new IllegalArgumentException("Invalid terminal decision identity");
        long fence = ((Number) fencing).longValue();
        String publicationId = java.util.UUID.nameUUIDFromBytes((job + "\u0000terminal\u0000" + reservation)
                .getBytes(java.nio.charset.StandardCharsets.UTF_8)).toString();
        Boolean decided = transactions.execute(status -> {
            Document guard = new Document("_id", job).append("tenantId", tenant).append("documentId", document)
                    .append("documentVersion", version).append("registration", "D03_REGISTERED")
                    .append("state", "PROCESSING").append("reservationId", reservation).append("attemptToken", reservation)
                    .append("ownerId", owner).append("fencingToken", fence).append("reservationSource", source)
                    .append("attemptCount", "RETRY_EXHAUSTED".equals(reason) ? POLICY_MAX_ATTEMPTS
                            : new Document("$gte", 1).append("$lte", POLICY_MAX_ATTEMPTS))
                    .append("$or", preparedExpired
                            ? List.of(new Document("commitPhase", "PREPARED").append("commitOperationId", reservation))
                            : List.of(new Document("commitPhase", new Document("$exists", false)),
                                    new Document("commitPhase", "FENCED")))
                    .append("leaseUntil", expired ? new Document("$type", "date") : new Document("$exists", true))
                    .append("$expr", expired
                            ? preparedExpired ? new Document("$lte", List.of("$leaseUntil", "$$NOW"))
                                    : new Document("$and", List.of(new Document("$lte", List.of("$leaseUntil", "$$NOW")),
                                            new Document("$lte", List.of("$nextEligibleAt", "$$NOW"))))
                            : new Document("$gt", List.of("$leaseUntil", "$$NOW")));
            Document ledger = mongo.getCollection(ExtractionAttemptsRepository.COLLECTION).findOneAndUpdate(guard,
                    List.of(new Document("$set", new Document("state", "FAILED").append("commitPhase", "FENCED")
                            .append("terminalReason", reason).append("terminalReservationId", reservation)
                            .append("terminalFencingToken", fence).append("terminalDecisionAt", "$$NOW"))),
                    new FindOneAndUpdateOptions().returnDocument(ReturnDocument.AFTER));
            if (ledger == null) return false;
            if (reservation.equals(ledger.getString("preparedAttemptId"))) {
                Query attemptProjection = Query.query(Criteria.where("_id").is(reservation).and("tenantId").is(tenant)
                        .and("documentId").is(document).and("documentVersion").is(version).and("jobId").is(job)
                        .and("authority").is("D03_REGISTERED").and("status").is("PROCESSING")
                        .and("ownerId").is(owner).and("fencingToken").is(fence));
                if (mongo.updateFirst(attemptProjection, new Update().set("status", "FAILED").set("failureCode", reason)
                        .currentDate("finishedAt"), "ingestion_attempts").getMatchedCount() != 1) {
                    throw new IllegalStateException("Terminal attempt projection requires reconciliation");
                }
            }
            Query documentGuard = Query.query(Criteria.where("_id").is(document).and("tenantId").is(tenant)
                    .and("documentVersion").is(version).and("status").is("PROCESSING"));
            Query jobGuard = Query.query(Criteria.where("_id").is(job).and("tenantId").is(tenant)
                    .and("documentId").is(document).and("documentVersion").is(version).and("status").is("PROCESSING")
                    .and("attemptToken").is(reservation).and("ownerId").is(owner).and("fencingToken").is(fence));
            if (mongo.updateFirst(documentGuard, new Update().inc("extractionRevision", 1), DocumentsRepository.DOCUMENTS).getMatchedCount() != 1
                    || mongo.updateFirst(jobGuard, new Update().inc("extractionRevision", 1), DocumentsRepository.JOBS).getMatchedCount() != 1) {
                throw new IllegalStateException("Terminal lifecycle guard requires reconciliation");
            }
            Document auditFilter = new Document("_id", source).append("tenantId", tenant).append("documentId", document)
                    .append("documentVersion", version).append("jobId", job).append("reservationId", reservation)
                    .append("decision", "OBSERVED");
            Document terminal = new Document("decision", "TERMINAL").append("reason", reason)
                    .append("reservationId", reservation).append("ownerId", owner).append("fencingToken", fence)
                    .append("correlationId", publicationId).append("verification", "VERIFIED").append("at", ledger.getDate("terminalDecisionAt"));
            if (mongo.getCollection("extraction_message_audit").updateOne(auditFilter,
                    new Document("$set", new Document("terminalDecision", terminal).append("decision", "TERMINAL")
                            .append("verification", "VERIFIED").append("recordedAt", ledger.getDate("terminalDecisionAt"))))
                    .getMatchedCount() != 1) throw new IllegalStateException("Terminal source audit requires reconciliation");
            Document intentGuard = new Document("_id", job).append("tenantId", tenant).append("documentId", document)
                    .append("documentVersion", version).append("jobId", job);
            Document sourceIdentity = new Document("namespace", "document-service")
                    .append("stream", source.getString("stream")).append("group", source.getString("group"))
                    .append("messageId", source.getString("messageId"));
            Document publication = new Document("identity", publicationId).append("state", "PENDING")
                    .append("reason", reason).append("source", sourceIdentity).append("tenantId", tenant)
                    .append("documentId", document).append("documentVersion", version).append("jobId", job)
                    .append("reservationId", reservation).append("fencingToken", fence)
                    .append("createdAt", ledger.getDate("terminalDecisionAt"));
            String deadLetterId = java.util.UUID.nameUUIDFromBytes(("d03-dlq:" + job.length() + ":" + job
                    + reservation.length() + ":" + reservation + reason.length() + ":" + reason)
                    .getBytes(java.nio.charset.StandardCharsets.UTF_8)).toString();
            Document deadLetter = new Document("identity", deadLetterId).append("state", "PENDING")
                    .append("reason", reason).append("source", sourceIdentity).append("tenantId", tenant)
                    .append("documentId", document).append("documentVersion", version).append("jobId", job)
                    .append("reservationId", reservation).append("fencingToken", fence)
                    .append("createdAt", ledger.getDate("terminalDecisionAt"));
            if (mongo.getCollection(DocumentsRepository.INGESTION_INTENTS).updateOne(intentGuard,
                    new Document("$setOnInsert", new Document("_id", job)).append("$set", new Document("terminalPublication", publication)
                            .append("deadLetterPublication", deadLetter)))
                    .getMatchedCount() != 1) throw new IllegalStateException("Terminal publication intent requires reconciliation");
            return true;
        });
        return Boolean.TRUE.equals(decided);
    }

    /** Kết quả xác minh reservation, không mặc định việc thiếu bằng chứng là rollback. */
    public enum ReservationResolution { CURRENT, SUPERSEDED, UNKNOWN }

    private boolean hasLabel(Throwable error, String label) {
        for (Throwable current = error; current != null; current = current.getCause()) {
            if (current instanceof MongoException mongoError && mongoError.hasErrorLabel(label)) return true;
        }
        return false;
    }

    private boolean valid(String tenant, String document, int version, String job, String owner,
            String reservation, long lease, int maxAttempts) {
        return tenant != null && !tenant.isBlank() && document != null && !document.isBlank() && version > 0
                && job != null && !job.isBlank() && owner != null && !owner.isBlank()
                && reservation != null && !reservation.isBlank() && lease > 0
                && maxAttempts > 0 && maxAttempts <= POLICY_MAX_ATTEMPTS;
    }

    /**
     * Gia hạn lease của owner hiện hành mà không cấp thêm attempt hoặc fencing token.
     * @param tenant tenant sở hữu
     * @param document document sở hữu
     * @param version phiên bản document
     * @param job logical job
     * @param owner worker hiện hành
     * @param reservationId reservation hiện hành
     * @param leaseMillis thời hạn lease
     * @param retryDelayMillis thời gian chờ sau lease
     * @return true nếu lease hợp lệ đã được gia hạn
     */
    public boolean renew(String tenant, String document, int version, String job, String owner,
            String reservationId, long leaseMillis, long retryDelayMillis) {
        if (!valid(tenant, document, version, job, owner, reservationId, leaseMillis, 1)
                || retryDelayMillis < 0) throw new IllegalArgumentException("Invalid extraction lease");
        Math.addExact(leaseMillis, Math.multiplyExact(retryDelayMillis, MAX_RETRY_DELAY_FACTOR));
        Document filter = new Document("_id", job).append("tenantId", tenant).append("documentId", document)
                .append("documentVersion", version).append("ownerId", owner).append("reservationId", reservationId)
                .append("attemptToken", reservationId).append("state", "PROCESSING")
                .append("attemptCount", new Document("$gte", 1).append("$lte", POLICY_MAX_ATTEMPTS))
                .append("$expr", new Document("$gt", List.of("$leaseUntil", "$$NOW")));
        Document fields = new Document("leaseUntil", new Document("$dateAdd", new Document("startDate", "$$NOW")
                .append("unit", "millisecond").append("amount", leaseMillis)))
                .append("nextEligibleAt", new Document("$dateAdd", new Document("startDate", "$$NOW")
                        .append("unit", "millisecond").append("amount", retryDeadlineAmount(leaseMillis, retryDelayMillis,
                                new Document("$subtract", List.of("$attemptCount", 1))))))
                .append("updatedAt", "$$NOW");
        var result = mongo.getCollection(ExtractionAttemptsRepository.COLLECTION).updateOne(filter,
                List.of(new Document("$set", fields)));
        return result.wasAcknowledged() && result.getMatchedCount() == 1;
    }

    private Document retryDeadlineAmount(long leaseMillis, long initialDelay, Object attemptIndex) {
        Document factor = new Document("$arrayElemAt", List.of(RETRY_DELAY_FACTORS, attemptIndex));
        return new Document("$add", List.of(leaseMillis, new Document("$multiply", List.of(initialDelay, factor))));
    }
}
