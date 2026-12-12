package com.linh.document.services.queue.impl;

import com.linh.document.constants.DocumentContract;
import com.linh.document.services.extraction.impl.DocumentExtractionProcessor;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.domain.Range;
import org.springframework.data.redis.connection.stream.Consumer;
import org.springframework.data.redis.connection.stream.MapRecord;
import org.springframework.data.redis.connection.stream.PendingMessage;
import org.springframework.data.redis.connection.stream.PendingMessages;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;

/** Opt-in recovery of this consumer's pending source messages without acknowledgement. */
@Configuration(proxyBeanMethods = false)
@EnableScheduling
@ConditionalOnProperty(name = "document.extraction.pending-recovery.enabled", havingValue = "true")
class PendingExtractionRecovery {
    private static final Logger LOGGER = LoggerFactory.getLogger(PendingExtractionRecovery.class);
    private static final long MIN_DELAY_MS = 1000;
    private static final long MAX_DELAY_MS = 300000;
    private static final int MAX_BATCH = 100;
    private final StringRedisTemplate redis;
    private final RedisExtractionStreamListener listener;
    private final Consumer consumer;
    private final int batchSize;
    private final long minIdleMs;
    private String cursor;

    PendingExtractionRecovery(StringRedisTemplate redis, RedisExtractionWorker worker, DocumentExtractionProcessor processor,
            @Value("${document.extraction.pending-recovery.group:}") String group,
            @Value("${document.extraction.pending-recovery.consumer:}") String owner,
            @Value("${document.extraction.pending-recovery.delay-ms:30000}") long delayMs,
            @Value("${document.extraction.pending-recovery.min-idle-ms:5000}") long minIdleMs,
            @Value("${document.extraction.pending-recovery.batch-size:25}") int batchSize) {
        if (group == null || group.isBlank() || owner == null || owner.isBlank() || delayMs < MIN_DELAY_MS
                || delayMs > MAX_DELAY_MS || minIdleMs < MIN_DELAY_MS || batchSize < 1 || batchSize > MAX_BATCH) {
            throw new IllegalArgumentException("Invalid pending recovery configuration");
        }
        this.redis = redis;
        this.listener = new RedisExtractionStreamListener(worker, processor, group, owner);
        this.consumer = Consumer.from(group, owner);
        this.batchSize = batchSize;
        this.minIdleMs = minIdleMs;
    }

    @Bean(name = "pendingExtractionTaskScheduler")
    ThreadPoolTaskScheduler taskScheduler() {
        var scheduler = new ThreadPoolTaskScheduler();
        scheduler.setPoolSize(1);
        scheduler.setThreadNamePrefix("pending-extraction-recovery-");
        scheduler.setWaitForTasksToCompleteOnShutdown(true);
        scheduler.setAwaitTerminationSeconds(30);
        return scheduler;
    }

    /** Scan a finite page; only entries pending for this consumer may be retried. */
    @Scheduled(fixedDelayString = "${document.extraction.pending-recovery.delay-ms:30000}", scheduler = "pendingExtractionTaskScheduler")
    synchronized void scan() {
        try {
            Range<String> range = cursor == null ? Range.unbounded()
                    : Range.rightUnbounded(Range.Bound.exclusive(cursor));
            PendingMessages pending = redis.opsForStream().pending(DocumentContract.INGEST_STREAM, consumer, range, batchSize);
            if (pending == null || pending.isEmpty()) { cursor = null; return; }
            PendingMessage entry;
            List<MapRecord<String, String, String>> records;
            for (int index = 0; index < pending.size(); index++) {
                entry = pending.get(index);
                cursor = entry.getIdAsString();
                if (entry.getElapsedTimeSinceLastDelivery().toMillis() < minIdleMs) continue;
                try {
                    records = redis.<String, String>opsForStream().range(DocumentContract.INGEST_STREAM,
                            Range.closed(cursor, cursor));
                    if (records != null && records.size() == 1) listener.onMessage(records.get(0));
                } catch (RuntimeException error) {
                    LOGGER.warn("Pending extraction requires reconciliation: {}", error.getClass().getSimpleName());
                }
            }
            if (pending.size() < batchSize) cursor = null;
        } catch (RuntimeException error) {
            LOGGER.warn("Pending extraction scan unavailable: {}", error.getClass().getSimpleName());
        }
    }
}
