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
    private final MongoTemplate mongo;
    private final DocumentExtractionProcessor processor;
    private final int batchSize;
    private String cursor;

    PreparedRecoveryScheduler(MongoTemplate mongo, DocumentExtractionProcessor processor,
            @Value("${document.extraction.recovery.delay-ms:30000}") long delay,
            @Value("${document.extraction.recovery.batch-size:25}") int batchSize) {
        if (delay < MIN_DELAY_MS || delay > MAX_DELAY_MS || batchSize < 1 || batchSize > MAX_BATCH_SIZE) {
            throw new IllegalArgumentException("Invalid prepared recovery schedule");
        }
        this.mongo = mongo;
        this.processor = processor;
        this.batchSize = batchSize;
    }

    /** Quét theo vòng hữu hạn để một intent chưa giải quyết không chặn job khác. */
    @Scheduled(fixedDelayString = "${document.extraction.recovery.delay-ms:30000}")
    synchronized void scan() {
        try {
            Document query = new Document("commitPhase", "PREPARED")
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
}
