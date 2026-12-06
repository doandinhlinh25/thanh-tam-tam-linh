package com.linh.document.services.queue;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.linh.document.constants.DocumentContract;
import com.linh.document.services.business.IngestionLifecycleService;
import java.time.Instant;
import java.util.*;
import org.bson.Document;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.FindAndModifyOptions;
import org.springframework.data.mongodb.core.query.*;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.transaction.support.TransactionTemplate;

/** At-least-once publisher; an attempt key fences duplicate stream deliveries after a crash. */
@Configuration
@EnableScheduling
@ConditionalOnProperty(name = "document.operations.enabled", havingValue = "true")
public class IngestionOutboxDispatcher {
    private static final DefaultRedisScript<Long> PUBLISH = new DefaultRedisScript<>(
            "if redis.call('EXISTS',KEYS[1]) == 1 then return 0 end " +
            "redis.call('XADD',KEYS[2],'*','payload',ARGV[1]); redis.call('SET',KEYS[1],'1'); return 1", Long.class);
    private final MongoTemplate mongo;
    private final StringRedisTemplate redis;
    private final ObjectMapper mapper;
    private final TransactionTemplate transactions;
    private final IngestionLifecycleService lifecycle;
    private final int maxFailures;
    public IngestionOutboxDispatcher(MongoTemplate mongo, StringRedisTemplate redis, ObjectMapper mapper,
            TransactionTemplate transactions, IngestionLifecycleService lifecycle,
            @org.springframework.beans.factory.annotation.Value("${document.operations.max-dispatch-failures:20}") int maxFailures) {
        this.mongo = mongo; this.redis = redis; this.mapper = mapper; this.transactions = transactions; this.lifecycle = lifecycle;
        if (maxFailures < 1 || maxFailures > 100) throw new IllegalArgumentException("Invalid outbox failure limit");
        this.maxFailures = maxFailures;
    }

    @Scheduled(fixedDelayString = "${document.operations.dispatch-ms:3000}")
    public void dispatch() {
        // No credentials/payloads in logs. Rows remain durable for the next bounded retry.
        for (int count = 0; count < 25; count++) {
            String owner = UUID.randomUUID().toString();
            Date now = new Date();
            var row = mongo.findAndModify(Query.query(new Criteria().andOperator(Criteria.where("status").is("PENDING"),
                    Criteria.where("nextAt").lte(now), new Criteria().orOperator(Criteria.where("claimUntil").exists(false), Criteria.where("claimUntil").lte(now)))),
                    new Update().set("claimOwner", owner).set("claimUntil", Date.from(Instant.now().plusSeconds(30))),
                    FindAndModifyOptions.options().returnNew(true), Document.class, "ingestion_outbox");
            if (row == null) break;
            try {
                String event = mapper.writeValueAsString(Map.of("event", DocumentContract.INGEST_EVENT, "eventVersion", 2,
                        "jobId", row.getString("jobId"), "attemptId", row.getString("attemptId"), "tenantId", row.getString("tenantId"),
                        "documentId", row.getString("documentId"), "documentVersion", row.get("documentVersion"), "occurredAt", Instant.now().toString()));
                Long published = redis.execute(PUBLISH, List.of("document-ingestion:attempt:" + row.getString("attemptId"), DocumentContract.INGEST_STREAM), event);
                if (published == null || (published != 0 && published != 1)) throw new IllegalStateException("Redis publish not confirmed");
                transactions.executeWithoutResult(status -> {
                    var marked = mongo.updateFirst(Query.query(Criteria.where("_id").is(row.getString("_id")).and("claimOwner").is(owner).and("status").is("PENDING")),
                            new Update().set("status", "SENT").set("sentAt", new Date()).unset("claimOwner").unset("claimUntil"), "ingestion_outbox");
                    if (marked.getModifiedCount() == 1) {
                        mongo.updateFirst(Query.query(Criteria.where("_id").is(row.getString("attemptId")).and("status").is("RETRY_PENDING")),
                                new Update().set("status", "QUEUED").set("stage", "queued").set("queuedAt", new Date()), "ingestion_attempts");
                        mongo.updateFirst(Query.query(Criteria.where("_id").is(row.getString("documentId")).and("tenantId").is(row.getString("tenantId"))
                                .and("currentAttemptId").is(row.getString("attemptId")).and("status").is("RETRY_PENDING")),
                                new Update().set("status", "QUEUED").set("updatedAt", new Date()), "documents");
                        mongo.updateFirst(Query.query(Criteria.where("_id").is(row.getString("jobId")).and("currentAttemptId").is(row.getString("attemptId"))
                                .and("status").is("RETRY_PENDING")), new Update().set("status", "QUEUED"), "ingestion_jobs");
                    }
                });
            } catch (Exception failure) {
                int attempts = row.getInteger("dispatchFailures", 0) + 1;
                mongo.updateFirst(Query.query(Criteria.where("_id").is(row.getString("_id")).and("claimOwner").is(owner)),
                        new Update().set("nextAt", Date.from(Instant.now().plusSeconds(Math.min(300, 1L << Math.min(8, attempts)))))
                                .set("status", attempts >= maxFailures ? "BLOCKED" : "PENDING")
                                .inc("dispatchFailures", 1).set("safeFailureCode", "DISPATCH_DELAYED").unset("claimOwner").unset("claimUntil"), "ingestion_outbox");
            }
        }
        lifecycle.expireLeases();
    }
}
