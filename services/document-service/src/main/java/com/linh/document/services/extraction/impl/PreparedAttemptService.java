package com.linh.document.services.extraction.impl;

import com.linh.document.repository.DocumentsRepository;
import com.linh.document.repository.ExtractionAttemptsRepository;
import com.linh.document.utils.IngestionJobIds;
import org.bson.Document;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Criteria;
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
            Query ledger = ledgerIdentity(tenant, document, version, job).addCriteria(Criteria.where("attemptCount").gte(0).lt(MAX_ATTEMPTS)
                    .and("fencingToken").gte(0)
                    .and("state").in("REGISTERED", "RETRY_WAIT").and("commitPhase").ne(PREPARED)
                    .and("preparedAttemptId").exists(false));
            if (mongo.updateFirst(ledger, new Update().set("preparedAttemptId", attemptId)
                    .inc("preparationRevision", 1), ExtractionAttemptsRepository.COLLECTION).getMatchedCount() != 1) return false;
            Query documentGuard = Query.query(Criteria.where("_id").is(document).and("tenantId").is(tenant)
                    .and("documentVersion").is(version).and("status").is("FAILED"));
            Query jobGuard = Query.query(Criteria.where("_id").is(job).and("tenantId").is(tenant)
                    .and("documentId").is(document).and("documentVersion").is(version).and("status").is("FAILED"));
            if (mongo.updateFirst(documentGuard, new Update().inc("extractionRevision", 1), DocumentsRepository.DOCUMENTS).getMatchedCount() != 1
                    || mongo.updateFirst(jobGuard, new Update().inc("extractionRevision", 1), DocumentsRepository.JOBS).getMatchedCount() != 1) {
                throw new IllegalStateException("Prepared attempt lifecycle changed");
            }
            Query intent = intentIdentity(tenant, document, version, job).addCriteria(Criteria.where("preparedAttemptId").exists(false)
                    .and("state").is("CONFIRMED"));
            if (mongo.updateFirst(intent, new Update().set("preparedAttemptId", attemptId)
                    .set("retryPreparationState", PREPARED), DocumentsRepository.INGESTION_INTENTS).getMatchedCount() != 1) {
                throw new IllegalStateException("Publication intent requires reconciliation");
            }
            mongo.getCollection(ATTEMPTS).insertOne(identity.append("manual", true).append("createdAt", new java.util.Date()));
            return true;
        });
        return Boolean.TRUE.equals(result);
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
