package com.linh.document.services.queue.impl;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.linh.document.constants.DocumentContract;
import com.linh.document.repository.ExtractionMessageAuditRepository;
import com.linh.document.services.extraction.impl.DocumentExtractionProcessor;
import com.linh.document.services.extraction.impl.IndexPublication;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.autoconfigure.condition.ConditionalOnMissingBean;
import org.springframework.context.annotation.Bean;
import org.springframework.data.redis.connection.stream.Consumer;
import org.springframework.data.redis.connection.stream.ReadOffset;
import org.springframework.data.redis.connection.stream.StreamOffset;
import org.springframework.data.redis.connection.stream.StreamReadOptions;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;
import org.springframework.stereotype.Component;

/** Opt-in D03 consumer. The existing publisher independently claims committed extraction attempts. */
@Component
@ConditionalOnProperty(name = "document.extraction.worker.enabled", havingValue = "true")
public final class AutomaticExtractionWorker {
    private static final Logger LOG = LoggerFactory.getLogger(AutomaticExtractionWorker.class);
    private final StringRedisTemplate redis;
    private final Consumer consumer;
    private final RedisExtractionStreamListener listener;

    /** Keep unqualified schedules (notably embedding inference) off the pending recovery thread. */
    @Bean("taskScheduler")
    @ConditionalOnMissingBean(name = "taskScheduler")
    static ThreadPoolTaskScheduler publicationScheduler() {
        var scheduler = new ThreadPoolTaskScheduler();
        scheduler.setThreadNamePrefix("document-scheduling-");
        return scheduler;
    }

    AutomaticExtractionWorker(StringRedisTemplate redis, RedisExtractionWorker worker,
            DocumentExtractionProcessor processor, ExtractionMessageAuditRepository audits, ObjectMapper mapper,
            PendingExtractionRecovery recovery, IndexPublication publication) {
        // Require both recovery and publication beans before taking ownership of any stream entry.
        this.redis = redis;
        this.consumer = recovery.consumer();
        // Verify the operator-provisioned group without resetting its offset or creating a second group.
        redis.opsForStream().pending(DocumentContract.INGEST_STREAM, consumer.getGroup());
        var ack = new SafeExtractionAcknowledger(redis, audits, mapper);
        this.listener = new RedisExtractionStreamListener(worker, processor, consumer.getGroup(), consumer.getName(), ack);
        recovery.enableAcknowledgements(ack);
    }

    @Scheduled(fixedDelayString = "${document.extraction.worker.poll-ms:1000}", scheduler = "pendingExtractionTaskScheduler")
    void poll() {
        try {
            var records = redis.<String, String>opsForStream().read(consumer, StreamReadOptions.empty().count(1),
                    StreamOffset.create(DocumentContract.INGEST_STREAM, ReadOffset.lastConsumed()));
            if (records != null) records.forEach(listener::onMessage);
        } catch (RuntimeException failure) {
            // An uncertain delivery stays in the PEL. The next tick must still accept new work.
            LOG.warn("Extraction delivery requires reconciliation: {}", failure.getClass().getSimpleName());
        }
    }
}
