package com.linh.document.services.extraction.impl;

import com.linh.document.repository.DocumentsRepository;
import com.linh.document.repository.ExtractionAttemptsRepository;
import com.linh.document.utils.IngestionJobIds;
import org.bson.Document;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.BasicQuery;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.data.mongodb.core.query.Update;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

/** Chuẩn bị identity bền vững cho retry; không cấp ownership hoặc execution attempt. */
@Service
public class PreparedAttemptService {
    private static final String ATTEMPTS = "ingestion_attempts";
    private static final String REGISTERED = "D03_REGISTERED";
    private static final String PREPARED = "PREPARED";
    private static final int MAX_ATTEMPTS = 5;
    private final MongoTemplate mongo;
    private final TransactionTemplate transactions;

    /**
     * @param mongo Document MongoDB
     * @param transactions transaction manager của Document
     */
    public PreparedAttemptService(MongoTemplate mongo, TransactionTemplate transactions) {
        this.mongo = mongo;
        this.transactions = transactions;
    }

    /**
     * Chuẩn bị một attempt gắn với ledger và publication intent hiện có.
     * @param tenant tenant đã xác minh
     * @param document document đã xác minh
     * @param version phiên bản document
     * @param job logical job
     * @param attemptId identity bất biến của attempt
     * @param actor actor đã được ủy quyền
     * @param key idempotency key
     * @return true nếu identity đã được chuẩn bị hoặc đã tồn tại trùng khớp
     */
    public boolean prepare(String tenant, String document, int version, String job, String attemptId,
            String actor, String key) {
        return prepareInternal(tenant, document, version, job, attemptId, actor, key, null);
    }

    /** Chuẩn bị retry tự động từ một quyết định đã fence; không cấp lượt execution. */
    boolean prepareAutomatic(Document failure) {
        String tenant = failure.getString("tenantId");
        String document = failure.getString("documentId");
        String job = failure.getString("_id");
        Integer version = failure.getInteger("documentVersion");
        Object fencing = failure.get("fencingToken");
        String prior = failure.getString("reservationId");
        String owner = failure.getString("ownerId");
        if (version == null || !(fencing instanceof Number) || prior == null || prior.isBlank()
                || owner == null || owner.isBlank() || failure.getString("retryFailureReason") == null
                || !java.util.List.of("STORAGE_CONNECTION_UNAVAILABLE", "WORKER_LEASE_EXPIRED")
                        .contains(failure.getString("retryFailureReason"))
                || !prior.equals(failure.getString("retryFailureReservationId"))
                || !java.util.Objects.equals(fencing, failure.get("retryFailureFencingToken"))) return false;
        String stable = java.util.UUID.nameUUIDFromBytes(("d03-auto-retry:" + job + ":" + fencing)
                .getBytes(java.nio.charset.StandardCharsets.UTF_8)).toString();
        return prepareInternal(tenant, document, version, job, stable, "d03-automatic-retry", stable, failure);
    }

    private boolean prepareInternal(String tenant, String document, int version, String job, String attemptId,
            String actor, String key, Document automaticFailure) {
        if (!valid(tenant, document, version, job, attemptId, actor, key)) {
            throw new IllegalArgumentException("Invalid prepared attempt identity");
        }
        if (!IngestionJobIds.forIdentity(document, version).equals(job)) {
            throw new IllegalArgumentException("Invalid logical job identity");
        }
        Boolean result = transactions.execute(status -> {
            Document identity = new Document("_id", attemptId).append("tenantId", tenant)
                    .append("documentId", document).append("documentVersion", version).append("jobId", job)
                    .append("requestedBy", actor).append("idempotencyKey", key).append("authority", REGISTERED)
                    .append("status", PREPARED);
            Document existing = mongo.getCollection(ATTEMPTS).find(new Document("_id", attemptId)).first();
            if (existing != null) {
                if (!identity.entrySet().stream().filter(entry -> !"status".equals(entry.getKey()))
                        .allMatch(entry -> java.util.Objects.equals(existing.get(entry.getKey()), entry.getValue()))
                        || !java.util.Set.of(PREPARED, "PROCESSING").contains(existing.getString("status"))) {
                    throw new IllegalStateException("Prepared attempt identity conflict");
                }
                Query ledger = ledgerIdentity(tenant, document, version, job).addCriteria(Criteria.where("preparedAttemptId").is(attemptId));
                Query intent = intentIdentity(tenant, document, version, job).addCriteria(Criteria.where("preparedAttemptId").is(attemptId));
                return mongo.exists(ledger, ExtractionAttemptsRepository.COLLECTION)
                        && mongo.exists(intent, DocumentsRepository.INGESTION_INTENTS);
            }
            Document priorRequest = mongo.getCollection(ATTEMPTS).find(new Document("tenantId", tenant)
                    .append("documentId", document).append("documentVersion", version).append("jobId", job)
                    .append("requestedBy", actor).append("idempotencyKey", key).append("authority", REGISTERED)).first();
            if (priorRequest != null && !attemptId.equals(priorRequest.getString("_id"))) {
                throw new IllegalStateException("Idempotency key already belongs to another attempt");
            }
            if (automaticFailure != null) {
                Document source = automaticFailure.get("reservationSource", Document.class);
                if (source == null) return false;
                Document audit = new Document("_id", source).append("tenantId", tenant).append("documentId", document)
                        .append("documentVersion", version).append("jobId", job).append("decision", "OBSERVED")
                        .append("retryDecisions", new Document("$elemMatch", new Document("reservationId", automaticFailure.getString("reservationId"))
                                .append("ownerId", automaticFailure.getString("ownerId")).append("fencingToken", automaticFailure.get("fencingToken"))
                                .append("reason", automaticFailure.getString("retryFailureReason")).append("outcome", "RETRY_WAIT")));
                if (mongo.getCollection("extraction_message_audit").find(audit).first() == null) return false;
            }
            retireFencedPreparation(tenant, document, version, job);
            Query ledger = ledgerIdentity(tenant, document, version, job).addCriteria(Criteria.where("attemptCount").gte(0).lt(MAX_ATTEMPTS)
                    .and("fencingToken").gte(0)
                    .and("state").in("REGISTERED", "RETRY_WAIT").and("commitPhase").ne(PREPARED)
                    .and("preparedAttemptId").exists(false));
            Document eligible = ledger.getQueryObject().append("$or", java.util.List.of(
                    new Document("state", "REGISTERED"),
                    new Document("state", "RETRY_WAIT").append("nextEligibleAt", new Document("$type", "date"))
                            .append("$expr", new Document("$lte", java.util.List.of("$nextEligibleAt", "$$NOW")))));
            if (automaticFailure != null) {
                eligible.put("state", "RETRY_WAIT");
                eligible.put("commitPhase", "FENCED");
                eligible.put("reservationId", automaticFailure.getString("reservationId"));
                eligible.put("ownerId", automaticFailure.getString("ownerId"));
                eligible.put("fencingToken", automaticFailure.get("fencingToken"));
                eligible.put("retryFailureReason", automaticFailure.getString("retryFailureReason"));
                eligible.put("retryFailureReservationId", automaticFailure.getString("reservationId"));
                eligible.put("retryFailureFencingToken", automaticFailure.get("fencingToken"));
            }
            if (mongo.updateFirst(new BasicQuery(eligible), new Update().set("preparedAttemptId", attemptId)
                    .inc("preparationRevision", 1), ExtractionAttemptsRepository.COLLECTION).getMatchedCount() != 1) {
                status.setRollbackOnly();
                return false;
            }
            String expectedStatus = automaticFailure == null ? "FAILED" : "PROCESSING";
            Query documentGuard = Query.query(Criteria.where("_id").is(document).and("tenantId").is(tenant)
                    .and("documentVersion").is(version).and("status").is(expectedStatus));
            Criteria jobCriteria = Criteria.where("_id").is(job).and("tenantId").is(tenant)
                    .and("documentId").is(document).and("documentVersion").is(version).and("status").is(expectedStatus);
            if (automaticFailure != null) jobCriteria = jobCriteria.and("attemptToken").is(automaticFailure.getString("reservationId"))
                    .and("ownerId").is(automaticFailure.getString("ownerId")).and("fencingToken").is(automaticFailure.get("fencingToken"));
            Query jobGuard = Query.query(jobCriteria);
            Update documentUpdate = new Update().inc("extractionRevision", 1);
            Update jobUpdate = new Update().inc("extractionRevision", 1);
            if (automaticFailure != null) {
                documentUpdate.set("status", "RETRY_PENDING").set("currentAttemptId", attemptId);
                jobUpdate.set("status", "RETRY_PENDING").set("currentAttemptId", attemptId);
            }
            if (mongo.updateFirst(documentGuard, documentUpdate, DocumentsRepository.DOCUMENTS).getMatchedCount() != 1
                    || mongo.updateFirst(jobGuard, jobUpdate, DocumentsRepository.JOBS).getMatchedCount() != 1) {
                throw new IllegalStateException("Prepared attempt lifecycle changed");
            }
            Query intent = intentIdentity(tenant, document, version, job).addCriteria(Criteria.where("preparedAttemptId").exists(false)
                    .and("state").is("CONFIRMED"));
            if (mongo.updateFirst(intent, new Update().set("preparedAttemptId", attemptId)
                    .set("retryPreparationState", PREPARED), DocumentsRepository.INGESTION_INTENTS).getMatchedCount() != 1) {
                throw new IllegalStateException("Publication intent requires reconciliation");
            }
            mongo.getCollection(ATTEMPTS).insertOne(identity.append("manual", automaticFailure == null).append("createdAt", new java.util.Date()));
            return true;
        });
        return Boolean.TRUE.equals(result);
    }

    private void retireFencedPreparation(String tenant, String document, int version, String job) {
        Document identity = new Document("_id", job).append("tenantId", tenant).append("documentId", document)
                .append("documentVersion", version).append("registration", REGISTERED);
        Document ledger = mongo.getCollection(ExtractionAttemptsRepository.COLLECTION).find(identity).first();
        if (ledger == null || !ledger.containsKey("preparedAttemptId")
                || ledger.getInteger("attemptCount", MAX_ATTEMPTS) >= MAX_ATTEMPTS) return;
        String prior = ledger.getString("preparedAttemptId");
        Document attemptIdentity = new Document("_id", prior).append("tenantId", tenant)
                .append("documentId", document).append("documentVersion", version).append("jobId", job)
                .append("authority", REGISTERED).append("status", "FAILED")
                .append("failureCode", new Document("$in", java.util.List.of("WORKER_LEASE_EXPIRED", "STORAGE_CONNECTION_UNAVAILABLE")))
                .append("ownerId", ledger.get("ownerId"))
                .append("fencingToken", ledger.get("fencingToken"));
        Document attempt = mongo.getCollection(ATTEMPTS).find(attemptIdentity).first();
        if (attempt == null || !"FENCED".equals(ledger.getString("commitPhase"))
                || !"RETRY_WAIT".equals(ledger.getString("state")) || !prior.equals(ledger.getString("reservationId"))) return;
        Document intentIdentity = new Document("_id", job).append("tenantId", tenant).append("documentId", document)
                .append("documentVersion", version).append("state", "CONFIRMED").append("preparedAttemptId", prior)
                .append("retryPublicationId", prior).append("retryPublicationState", "CONFIRMED");
        Document intent = mongo.getCollection(DocumentsRepository.INGESTION_INTENTS).find(intentIdentity).first();
        if (intent == null) return;
        if (mongo.updateFirst(new org.springframework.data.mongodb.core.query.BasicQuery(attemptIdentity),
                new Update().inc("preparationRevision", 1), ATTEMPTS).getMatchedCount() != 1) {
            throw new IllegalStateException("Prior execution requires reconciliation");
        }
        Document priorPublication = new Document("publicationId", prior).append("state", "CONFIRMED")
                .append("confirmedAt", intent.get("retryConfirmedAt")).append("claimToken", intent.get("retryClaimToken"))
                .append("leaseUntil", intent.get("retryLeaseUntil")).append("updatedAt", intent.get("retryUpdatedAt"));
        Query retired = ledgerIdentity(tenant, document, version, job).addCriteria(Criteria.where("preparedAttemptId").is(prior)
                .and("reservationId").is(prior).and("state").is("RETRY_WAIT").and("commitPhase").is("FENCED")
                .and("fencingToken").is(ledger.get("fencingToken")).and("attemptCount").lt(MAX_ATTEMPTS));
        if (mongo.updateFirst(retired, new Update().unset("preparedAttemptId"), ExtractionAttemptsRepository.COLLECTION)
                .getMatchedCount() != 1) throw new IllegalStateException("Fenced preparation changed");
        Update retireIntent = new Update().push("retryPublicationHistory", priorPublication).unset("preparedAttemptId")
                .unset("retryPreparationState").unset("retryPublicationState").unset("retryPublicationId")
                .unset("retryClaimToken").unset("retryLeaseUntil").unset("retryUpdatedAt").unset("retryConfirmedAt");
        if (mongo.updateFirst(new org.springframework.data.mongodb.core.query.BasicQuery(intentIdentity), retireIntent,
                DocumentsRepository.INGESTION_INTENTS).getMatchedCount() != 1) {
            throw new IllegalStateException("Prior publication requires reconciliation");
        }
    }

    private Query ledgerIdentity(String tenant, String document, int version, String job) {
        return Query.query(Criteria.where("_id").is(job).and("tenantId").is(tenant).and("documentId").is(document)
                .and("documentVersion").is(version).and("registration").is(REGISTERED));
    }

    private Query intentIdentity(String tenant, String document, int version, String job) {
        return Query.query(Criteria.where("_id").is(job).and("tenantId").is(tenant).and("documentId").is(document)
                .and("documentVersion").is(version));
    }

    private boolean valid(String tenant, String document, int version, String job, String attempt,
            String actor, String key) {
        return tenant != null && !tenant.isBlank() && document != null && !document.isBlank() && version > 0
                && job != null && !job.isBlank() && attempt != null && !attempt.isBlank()
                && actor != null && !actor.isBlank() && key != null && !key.isBlank();
    }
}
