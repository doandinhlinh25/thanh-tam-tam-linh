package com.linh.document.services.queue.impl;

import com.linh.document.repository.DocumentsRepository;
import com.linh.document.repository.ExtractionAttemptsRepository;
import com.linh.document.utils.IngestionJobIds;
import com.mongodb.WriteConcern;
import com.mongodb.ReadConcern;
import com.mongodb.MongoException;
import com.mongodb.client.model.FindOneAndUpdateOptions;
import com.mongodb.client.model.ReturnDocument;
import java.util.List;
import org.bson.Document;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.data.mongodb.core.query.Update;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

/** Publish lần đầu cho retry PREPARED; kết quả chưa rõ luôn cần đối soát riêng. */
@Service
class PreparedRetryPublisher {
    private static final String PREPARED = "PREPARED";
    private static final String CLAIMED = "CLAIMED";
    private static final String CONFIRMED = "CONFIRMED";
    private static final String UNCERTAIN = "RECONCILIATION_REQUIRED";
    private static final String RETRY_PENDING = "RETRY_PENDING";
    private static final String QUEUED = "QUEUED";
    private static final int MAX_ATTEMPTS = 5;
    private static final int MAX_CONFIRMATION_ATTEMPTS = 3;
    private static final long CONFIRMATION_RETRY_DELAY_MS = 25L;
    private final MongoTemplate mongo;
    private final TransactionTemplate transactions;
    private final RedisIngestionQueueImpl queue;

    PreparedRetryPublisher(MongoTemplate mongo, TransactionTemplate transactions, RedisIngestionQueueImpl queue) {
        this.mongo = mongo;
        this.transactions = transactions;
        this.queue = queue;
    }

    boolean publish(String tenant, String document, int version, String job, String attempt, String token,
            long leaseMillis, long aofTimeoutMillis) {
        if (!valid(tenant, document, version, job, attempt, token, leaseMillis, aofTimeoutMillis)
                || !IngestionJobIds.forIdentity(document, version).equals(job)) {
            throw new IllegalArgumentException("Invalid prepared publication identity");
        }
        if (!claim(tenant, document, version, job, attempt, token, leaseMillis)) return false;
        try {
            if (!queue.enqueuePreparedDurably(tenant, document, version, job, attempt, aofTimeoutMillis)) {
                uncertain(tenant, document, version, job, attempt, token);
                return false;
            }
            if (!confirmWithTransientRetry(tenant, document, version, job, attempt, token)) {
                uncertain(tenant, document, version, job, attempt, token);
                return false;
            }
            return true;
        } catch (RuntimeException error) {
            if (unknownCommit(error)) {
                try {
                    if (confirmed(tenant, document, version, job, attempt, token)) return true;
                } catch (RuntimeException reconciliationError) { error.addSuppressed(reconciliationError); }
            }
            try { uncertain(tenant, document, version, job, attempt, token); }
            catch (RuntimeException reconciliationError) { error.addSuppressed(reconciliationError); }
            throw error;
        }
    }

    private boolean confirmWithTransientRetry(String tenant, String document, int version,
            String job, String attempt, String token) {
        for (int tryNumber = 1; tryNumber <= MAX_CONFIRMATION_ATTEMPTS; tryNumber++) {
            try {
                return confirm(tenant, document, version, job, attempt, token);
            } catch (RuntimeException error) {
                if (unknownCommit(error)) {
                    if (confirmed(tenant, document, version, job, attempt, token)) return true;
                    throw error;
                }
                if (!transientTransaction(error) || tryNumber == MAX_CONFIRMATION_ATTEMPTS) throw error;
                pauseBeforeConfirmationRetry(tryNumber);
            }
        }
        return false;
    }

    private boolean transientTransaction(Throwable error) {
        for (Throwable current = error; current != null; current = current.getCause()) {
            if (current instanceof MongoException mongoError
                    && (mongoError.hasErrorLabel("TransientTransactionError") || mongoError.getCode() == 112)) return true;
        }
        return false;
    }

    private void pauseBeforeConfirmationRetry(int tryNumber) {
        try {
            Thread.sleep(Math.multiplyExact(CONFIRMATION_RETRY_DELAY_MS, tryNumber));
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("Publication confirmation retry interrupted", error);
        }
    }

    private boolean unknownCommit(Throwable error) {
        for (Throwable current = error; current != null; current = current.getCause()) {
            if (current instanceof MongoException mongoError
                    && mongoError.hasErrorLabel("UnknownTransactionCommitResult")) return true;
        }
        return false;
    }

    private boolean confirmed(String tenant, String document, int version, String job, String attempt, String token) {
        Document identity = intentIdentity(tenant, document, version, job, attempt)
                .append("retryPublicationState", CONFIRMED).append("retryPublicationId", attempt)
                .append("retryClaimToken", token);
        return mongo.getCollection(DocumentsRepository.INGESTION_INTENTS).withReadConcern(ReadConcern.MAJORITY)
                .find(identity).first() != null;
    }

    private boolean claim(String tenant, String document, int version, String job, String attempt, String token,
            long leaseMillis) {
        Boolean claimed = transactions.execute(status -> {
            Query ledger = Query.query(Criteria.where("_id").is(job).and("tenantId").is(tenant)
                    .and("documentId").is(document).and("documentVersion").is(version)
                    .and("registration").is("D03_REGISTERED").and("preparedAttemptId").is(attempt)
                    .and("attemptCount").gte(0).lt(MAX_ATTEMPTS).and("commitPhase").ne(PREPARED)
                    .and("state").in("REGISTERED", "RETRY_WAIT"));
            Query prepared = Query.query(Criteria.where("_id").is(attempt).and("tenantId").is(tenant)
                    .and("documentId").is(document).and("documentVersion").is(version).and("jobId").is(job)
                    .and("authority").is("D03_REGISTERED").and("status").is(PREPARED));
            Query documentGuard = documentGuard(tenant, document, version, attempt);
            Query jobGuard = jobGuard(tenant, document, version, job, attempt);
            if (mongo.updateFirst(ledger, new Update().inc("publicationRevision", 1), ExtractionAttemptsRepository.COLLECTION).getMatchedCount() != 1
                    || mongo.updateFirst(prepared, new Update().inc("publicationRevision", 1), "ingestion_attempts").getMatchedCount() != 1
                    || mongo.updateFirst(documentGuard, new Update().inc("extractionRevision", 1), DocumentsRepository.DOCUMENTS).getMatchedCount() != 1
                    || mongo.updateFirst(jobGuard, new Update().inc("extractionRevision", 1), DocumentsRepository.JOBS).getMatchedCount() != 1) {
                status.setRollbackOnly();
                return false;
            }
            Document filter = intentIdentity(tenant, document, version, job, attempt)
                    .append("state", CONFIRMED).append("retryPreparationState", PREPARED)
                    .append("retryPublicationState", new Document("$exists", false));
            Document fields = new Document("retryPublicationState", CLAIMED)
                    .append("retryPublicationId", new Document("$literal", attempt))
                    .append("retryClaimToken", new Document("$literal", token))
                    .append("retryLeaseUntil", new Document("$dateAdd", new Document("startDate", "$$NOW")
                            .append("unit", "millisecond").append("amount", leaseMillis)))
                    .append("retryUpdatedAt", "$$NOW");
            Document result = mongo.getCollection(DocumentsRepository.INGESTION_INTENTS).findOneAndUpdate(filter,
                    List.of(new Document("$set", fields)), new FindOneAndUpdateOptions().returnDocument(ReturnDocument.AFTER));
            if (result == null) { status.setRollbackOnly(); return false; }
            return true;
        });
        return Boolean.TRUE.equals(claimed);
    }

    private boolean confirm(String tenant, String document, int version, String job, String attempt, String token) {
        Boolean confirmed = transactions.execute(status -> {
            Document filter = intentIdentity(tenant, document, version, job, attempt)
                    .append("retryPublicationState", CLAIMED).append("retryClaimToken", token)
                    .append("$expr", new Document("$gt", List.of("$retryLeaseUntil", "$$NOW")));
            Document fields = new Document("retryPublicationState", CONFIRMED).append("retryConfirmedAt", "$$NOW");
            Document result = mongo.getCollection(DocumentsRepository.INGESTION_INTENTS).findOneAndUpdate(filter,
                    List.of(new Document("$set", fields)), new FindOneAndUpdateOptions().returnDocument(ReturnDocument.AFTER));
            if (result == null) { status.setRollbackOnly(); return false; }
            Query ledger = Query.query(Criteria.where("_id").is(job).and("tenantId").is(tenant)
                    .and("documentId").is(document).and("documentVersion").is(version)
                    .and("registration").is("D03_REGISTERED").and("preparedAttemptId").is(attempt)
                    .and("attemptCount").gte(0).lt(MAX_ATTEMPTS).and("commitPhase").ne(PREPARED)
                    .and("state").in("REGISTERED", "RETRY_WAIT"));
            Query prepared = Query.query(Criteria.where("_id").is(attempt).and("tenantId").is(tenant)
                    .and("documentId").is(document).and("documentVersion").is(version).and("jobId").is(job)
                    .and("authority").is("D03_REGISTERED").and("status").is(PREPARED));
            if (mongo.updateFirst(ledger, new Update().inc("publicationRevision", 1), ExtractionAttemptsRepository.COLLECTION).getMatchedCount() != 1
                    || mongo.updateFirst(prepared, new Update().inc("publicationRevision", 1), "ingestion_attempts").getMatchedCount() != 1
                    || mongo.updateFirst(documentGuard(tenant, document, version, attempt), new Update().set("status", QUEUED),
                    DocumentsRepository.DOCUMENTS).getMatchedCount() != 1
                    || mongo.updateFirst(jobGuard(tenant, document, version, job, attempt), new Update().set("status", QUEUED),
                            DocumentsRepository.JOBS).getMatchedCount() != 1) {
                status.setRollbackOnly();
                return false;
            }
            return true;
        });
        return Boolean.TRUE.equals(confirmed);
    }

    private void uncertain(String tenant, String document, int version, String job, String attempt, String token) {
        Document filter = intentIdentity(tenant, document, version, job, attempt)
                .append("retryPublicationState", CLAIMED).append("retryClaimToken", token);
        mongo.getCollection(DocumentsRepository.INGESTION_INTENTS).withWriteConcern(WriteConcern.MAJORITY)
                .updateOne(filter, new Document("$set", new Document("retryPublicationState", UNCERTAIN))
                        .append("$currentDate", new Document("retryUpdatedAt", true)));
    }

    private Query documentGuard(String tenant, String document, int version, String attempt) {
        return Query.query(Criteria.where("_id").is(document).and("tenantId").is(tenant)
                .and("documentVersion").is(version).and("status").is(RETRY_PENDING).and("currentAttemptId").is(attempt));
    }

    private Query jobGuard(String tenant, String document, int version, String job, String attempt) {
        return Query.query(Criteria.where("_id").is(job).and("tenantId").is(tenant).and("documentId").is(document)
                .and("documentVersion").is(version).and("status").is(RETRY_PENDING).and("currentAttemptId").is(attempt));
    }

    private Document intentIdentity(String tenant, String document, int version, String job, String attempt) {
        return new Document("_id", job).append("tenantId", tenant).append("documentId", document)
                .append("documentVersion", version).append("preparedAttemptId", attempt);
    }

    private boolean valid(String tenant, String document, int version, String job, String attempt, String token,
            long leaseMillis, long aofTimeoutMillis) {
        return tenant != null && !tenant.isBlank() && document != null && !document.isBlank() && version > 0
                && job != null && !job.isBlank() && attempt != null && !attempt.isBlank()
                && token != null && !token.isBlank() && leaseMillis > 0 && aofTimeoutMillis > 0;
    }
}
