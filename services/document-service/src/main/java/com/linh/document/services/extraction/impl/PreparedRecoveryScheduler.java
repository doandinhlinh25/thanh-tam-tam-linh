package com.linh.document.services.extraction.impl;

import com.linh.document.repository.ExtractionAttemptsRepository;
import com.mongodb.ReadConcern;
import java.util.List;
import org.bson.Document;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;

/** Đối soát các intent hết lease; chỉ được kích hoạt bằng cấu hình sandbox tường minh. */
@Configuration(proxyBeanMethods = false)
@EnableScheduling
@ConditionalOnProperty(name = "document.extraction.recovery.enabled", havingValue = "true")
class PreparedRecoveryScheduler {
    private static final Logger LOGGER = LoggerFactory.getLogger(PreparedRecoveryScheduler.class);
    private static final long MIN_DELAY_MS = 1000L;
    private static final long MAX_DELAY_MS = 300000L;
    private static final int MAX_BATCH_SIZE = 100;
    private static final int MAX_EXECUTION_ATTEMPTS = 5;
    private final MongoTemplate mongo;
    private final DocumentExtractionProcessor processor;
    private final PreparedAttemptService preparedAttempts;
    private final ExtractionReservationService reservations;
    private final int batchSize;
    private String cursor;
    private String retryCursor;
    private String unpreparedCursor;

    PreparedRecoveryScheduler(MongoTemplate mongo, DocumentExtractionProcessor processor, PreparedAttemptService preparedAttempts,
            ExtractionReservationService reservations,
            @Value("${document.extraction.recovery.delay-ms:30000}") long delay,
            @Value("${document.extraction.recovery.batch-size:25}") int batchSize) {
        if (delay < MIN_DELAY_MS || delay > MAX_DELAY_MS || batchSize < 1 || batchSize > MAX_BATCH_SIZE) {
            throw new IllegalArgumentException("Invalid prepared recovery schedule");
        }
        this.mongo = mongo;
        this.processor = processor;
        this.preparedAttempts = preparedAttempts;
        this.reservations = reservations;
        this.batchSize = batchSize;
    }

    /** Fence expired reservations that never entered commit preparation. */
    @Scheduled(fixedDelayString = "${document.extraction.recovery.delay-ms:30000}")
    synchronized void scanUnprepared() {
        try {
            Document filter = new Document("state", "PROCESSING")
                    .append("commitPhase", new Document("$ne", "PREPARED"))
                    .append("attemptCount", new Document("$gte", 1).append("$lte", MAX_EXECUTION_ATTEMPTS))
                    .append("leaseUntil", new Document("$type", "date"))
                    .append("nextEligibleAt", new Document("$type", "date"))
                    .append("$expr", new Document("$and", List.of(
                            new Document("$lte", List.of("$leaseUntil", "$$NOW")),
                            new Document("$lte", List.of("$nextEligibleAt", "$$NOW")))));
            if (unpreparedCursor != null) filter.append("_id", new Document("$gt", unpreparedCursor));
            List<Document> attempts = mongo.getCollection(ExtractionAttemptsRepository.COLLECTION)
                    .withReadConcern(ReadConcern.MAJORITY).find(filter).sort(new Document("_id", 1))
                    .limit(batchSize).into(new java.util.ArrayList<>());
            for (Document attempt : attempts) {
                unpreparedCursor = attempt.getString("_id");
                try { reservations.recoverExpiredUnprepared(attempt); }
                catch (RuntimeException error) { LOGGER.warn("Expired reservation requires reconciliation: {}", error.getClass().getSimpleName()); }
            }
            if (attempts.size() < batchSize) unpreparedCursor = null;
        } catch (RuntimeException error) {
            LOGGER.warn("Expired reservation scan unavailable: {}", error.getClass().getSimpleName());
        }
    }

    /** Quét theo vòng hữu hạn để một intent chưa giải quyết không chặn job khác. */
    @Scheduled(fixedDelayString = "${document.extraction.recovery.delay-ms:30000}")
    synchronized void scan() {
        try {
            Document query = new Document("commitPhase", "PREPARED")
                    .append("leaseUntil", new Document("$type", "date"))
                    .append("$expr", new Document("$lte", List.of("$leaseUntil", "$$NOW")));
            if (cursor != null) query.append("_id", new Document("$gt", cursor));
            List<Document> attempts = mongo.getCollection(ExtractionAttemptsRepository.COLLECTION)
                    .withReadConcern(ReadConcern.MAJORITY).find(query).sort(new Document("_id", 1))
                    .limit(batchSize).into(new java.util.ArrayList<>());
            if (attempts.isEmpty()) {
                cursor = null;
                return;
            }
            DocumentExtractionProcessor.RecoveryState state;
            for (Document attempt : attempts) {
                cursor = attempt.getString("_id");
                try {
                    state = processor.recoverPrepared(attempt);
                    if (state == DocumentExtractionProcessor.RecoveryState.UNKNOWN
                            || state == DocumentExtractionProcessor.RecoveryState.CURRENT_OUTCOME_UNKNOWN) {
                        LOGGER.warn("Prepared extraction recovery remains unresolved");
                    }
                } catch (RuntimeException error) {
                    LOGGER.warn("Prepared extraction recovery could not progress: {}", error.getClass().getSimpleName());
                }
            }
            if (attempts.size() < batchSize) cursor = null;
        } catch (RuntimeException error) {
            LOGGER.warn("Prepared extraction recovery scan unavailable: {}", error.getClass().getSimpleName());
        }
    }
    /** Chuẩn bị lô retry đã đến hạn, không cấp reservation hoặc thực hiện side effect ngoài MongoDB. */
    @Scheduled(fixedDelayString = "${document.extraction.recovery.delay-ms:30000}")
    synchronized void scanRetry() {
        try {
            Document filter = new Document("state", "RETRY_WAIT").append("commitPhase", "FENCED")
                    .append("attemptCount", new Document("$gte", 1).append("$lt", MAX_EXECUTION_ATTEMPTS))
                    .append("retryFailureReason", new Document("$in", List.of("STORAGE_CONNECTION_UNAVAILABLE", "WORKER_LEASE_EXPIRED")))
                    .append("nextEligibleAt", new Document("$type", "date"))
                    .append("$or", List.of(new Document("preparedAttemptId", new Document("$exists", false)),
                            new Document("$expr", new Document("$eq", List.of("$preparedAttemptId", "$reservationId")))))
                    .append("$expr", new Document("$and", List.of(
                            new Document("$lte", List.of("$nextEligibleAt", "$$NOW")),
                            new Document("$eq", List.of("$reservationId", "$retryFailureReservationId")),
                            new Document("$eq", List.of("$fencingToken", "$retryFailureFencingToken")))));
            if (retryCursor != null) filter.append("_id", new Document("$gt", retryCursor));
            List<Document> attempts = mongo.getCollection(ExtractionAttemptsRepository.COLLECTION)
                    .withReadConcern(ReadConcern.MAJORITY).find(filter).sort(new Document("_id", 1))
                    .limit(batchSize).into(new java.util.ArrayList<>());
            for (Document attempt : attempts) {
                retryCursor = attempt.getString("_id");
                try {
                    if (!preparedAttempts.prepareAutomatic(attempt)) LOGGER.warn("Automatic retry requires reconciliation");
                } catch (RuntimeException error) {
                    LOGGER.warn("Automatic retry preparation unavailable: {}", error.getClass().getSimpleName());
                }
            }
            if (attempts.size() < batchSize) retryCursor = null;
        } catch (RuntimeException error) {
            LOGGER.warn("Automatic retry scan unavailable: {}", error.getClass().getSimpleName());
        }
    }

}
