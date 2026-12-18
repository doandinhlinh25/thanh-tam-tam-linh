package com.linh.document.services.queue.impl;

import com.linh.document.repository.DocumentsRepository;
import com.mongodb.ReadConcern;
import com.mongodb.WriteConcern;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.bson.Document;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Bean;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;

/** Sandbox opt-in dispatch of untouched prepared retry intents; never replays uncertain writes. */
@Configuration(proxyBeanMethods = false)
@EnableScheduling
@ConditionalOnProperty(name = "document.prepared-retry.dispatch.enabled", havingValue = "true")
class PreparedRetryDispatcher {
    private static final Logger LOGGER = LoggerFactory.getLogger(PreparedRetryDispatcher.class);
    private static final long MIN_DELAY = 1000L;
    private static final long MAX_DELAY = 300000L;
    private static final int MAX_BATCH = 100;
    private final MongoTemplate mongo;
    private final PreparedRetryPublisher publisher;
    private final int batchSize;
    private final long leaseMillis;
    private final long aofTimeoutMillis;
    private String cursor;
    private String expiredCursor;

    PreparedRetryDispatcher(MongoTemplate mongo, PreparedRetryPublisher publisher,
            @Value("${document.prepared-retry.dispatch.delay-ms:30000}") long delay,
            @Value("${document.prepared-retry.dispatch.batch-size:25}") int batchSize,
            @Value("${document.prepared-retry.dispatch.lease-ms:60000}") long leaseMillis,
            @Value("${document.prepared-retry.dispatch.aof-timeout-ms:3000}") long aofTimeoutMillis) {
        if (delay < MIN_DELAY || delay > MAX_DELAY || batchSize < 1 || batchSize > MAX_BATCH
                || leaseMillis <= aofTimeoutMillis || aofTimeoutMillis <= 0) {
            throw new IllegalArgumentException("Invalid prepared retry dispatch configuration");
        }
        this.mongo = mongo;
        this.publisher = publisher;
        this.batchSize = batchSize;
        this.leaseMillis = leaseMillis;
        this.aofTimeoutMillis = aofTimeoutMillis;
    }

    @Bean(name = "preparedRetryTaskScheduler")
    ThreadPoolTaskScheduler taskScheduler() {
        var scheduler = new ThreadPoolTaskScheduler();
        scheduler.setPoolSize(1);
        scheduler.setThreadNamePrefix("prepared-retry-dispatch-");
        scheduler.setWaitForTasksToCompleteOnShutdown(true);
        scheduler.setAwaitTerminationSeconds(30);
        return scheduler;
    }

    /** Process a bounded batch; MongoDB claim is the authority for concurrent dispatchers. */
    @Scheduled(fixedDelayString = "${document.prepared-retry.dispatch.delay-ms:30000}", scheduler = "preparedRetryTaskScheduler")
    synchronized void scan() {
        markExpiredClaims();
        try {
            Document filter = new Document("state", "CONFIRMED").append("retryPreparationState", "PREPARED")
                    .append("retryPublicationState", new Document("$exists", false));
            if (cursor != null) filter.append("_id", new Document("$gt", cursor));
            List<Document> batch = mongo.getCollection(DocumentsRepository.INGESTION_INTENTS)
                    .withReadConcern(ReadConcern.MAJORITY).find(filter).sort(new Document("_id", 1))
                    .limit(batchSize).into(new ArrayList<>());
            Document intent;
            for (int index = 0; index < batch.size(); index++) {
                intent = batch.get(index);
                cursor = intent.getString("_id");
                try {
                    publisher.publish(intent.getString("tenantId"), intent.getString("documentId"),
                            intent.getInteger("documentVersion"), cursor, intent.getString("preparedAttemptId"),
                            UUID.randomUUID().toString(), leaseMillis, aofTimeoutMillis);
                } catch (RuntimeException error) {
                    LOGGER.warn("Prepared retry dispatch requires reconciliation: {}", error.getClass().getSimpleName());
                }
            }
            if (batch.size() < batchSize) cursor = null;
        } catch (RuntimeException error) {
            LOGGER.warn("Prepared retry dispatch scan unavailable: {}", error.getClass().getSimpleName());
        }
    }

    private void markExpiredClaims() {
        try {
            Document filter = expiredFilter();
            if (expiredCursor != null) filter.append("_id", new Document("$gt", expiredCursor));
            List<Document> batch = mongo.getCollection(DocumentsRepository.INGESTION_INTENTS)
                    .withReadConcern(ReadConcern.MAJORITY).find(filter).sort(new Document("_id", 1))
                    .limit(batchSize).into(new ArrayList<>());
            Document intent;
            for (int index = 0; index < batch.size(); index++) {
                intent = batch.get(index);
                expiredCursor = intent.getString("_id");
                String token = intent.getString("retryClaimToken");
                String attempt = intent.getString("retryPublicationId");
                if (token == null || token.isBlank() || attempt == null || attempt.isBlank()
                        || !attempt.equals(intent.getString("preparedAttemptId"))) continue;
                Document guarded = expiredFilter().append("_id", expiredCursor).append("retryClaimToken", token)
                        .append("retryPublicationId", attempt).append("preparedAttemptId", attempt);
                long changed = mongo.getCollection(DocumentsRepository.INGESTION_INTENTS).withWriteConcern(WriteConcern.MAJORITY)
                        .updateOne(guarded, new Document("$set", new Document("retryPublicationState", "RECONCILIATION_REQUIRED"))
                                .append("$currentDate", new Document("retryUpdatedAt", true))).getModifiedCount();
                if (changed == 1) LOGGER.warn("Expired retry publication claim requires reconciliation");
            }
            if (batch.size() < batchSize) expiredCursor = null;
        } catch (RuntimeException error) {
            LOGGER.warn("Expired retry publication scan unavailable: {}", error.getClass().getSimpleName());
        }
    }

    private Document expiredFilter() {
        return new Document("retryPublicationState", "CLAIMED").append("retryLeaseUntil", new Document("$type", "date"))
                .append("$expr", new Document("$lte", List.of("$retryLeaseUntil", "$$NOW")));
    }
}
