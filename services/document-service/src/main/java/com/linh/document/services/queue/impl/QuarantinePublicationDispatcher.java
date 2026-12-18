package com.linh.document.services.queue.impl;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.mongodb.ReadConcern;
import com.mongodb.WriteConcern;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.bson.Document;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;

/** Dispatches verified minimal quarantine obligations when explicitly enabled. */
@Configuration(proxyBeanMethods = false)
@EnableScheduling
@ConditionalOnProperty(name = "document.terminal.quarantine.enabled", havingValue = "true")
final class QuarantinePublicationDispatcher {
    private static final String AUDIT_COLLECTION = "extraction_message_audit";
    private static final String OBSERVED = "OBSERVED";
    private static final String TENANT_MISMATCH = "TENANT_MISMATCH";
    private static final String PENDING = "PENDING";
    private static final String CLAIMED = "CLAIMED";
    private static final String CONFIRMED = "CONFIRMED";
    private static final Logger LOGGER = LoggerFactory.getLogger(QuarantinePublicationDispatcher.class);
    private final MongoTemplate mongo;
    private final TerminalStreamPublisher publisher;
    private final ObjectMapper mapper;
    private final int batchSize;
    private final long leaseMillis;
    private final long aofTimeoutMillis;

    QuarantinePublicationDispatcher(MongoTemplate mongo, StringRedisTemplate redis, ObjectMapper mapper,
            @Value("${document.terminal.quarantine.batch-size:20}") int batchSize,
            @Value("${document.terminal.quarantine.lease-ms:30000}") long leaseMillis,
            @Value("${document.terminal.quarantine.aof-timeout-ms:3000}") long aofTimeoutMillis) {
        if (mongo == null || redis == null || mapper == null || batchSize < 1 || batchSize > 100
                || leaseMillis < 1000 || aofTimeoutMillis < 1) throw new IllegalArgumentException("Invalid quarantine dispatcher configuration");
        this.mongo = mongo;
        this.publisher = new TerminalStreamPublisher(redis);
        this.mapper = mapper;
        this.batchSize = batchSize;
        this.leaseMillis = leaseMillis;
        this.aofTimeoutMillis = aofTimeoutMillis;
    }

    @Scheduled(fixedDelayString = "${document.terminal.quarantine.delay-ms:30000}")
    void scan() {
        try {
            dispatchPending(batchSize);
        } catch (RuntimeException error) {
            LOGGER.warn("Quarantine publication scan deferred: {}", error.getClass().getSimpleName());
        }
    }

    int dispatchPending(int limit) {
        if (limit < 1 || limit > batchSize) throw new IllegalArgumentException("Invalid quarantine batch size");
        List<Document> candidates = mongo.getCollection(AUDIT_COLLECTION).withReadConcern(ReadConcern.MAJORITY)
                .find(eligibleFilter()).limit(limit).into(new java.util.ArrayList<>());
        int confirmed = 0;
        for (Document candidate : candidates) {
            try {
                Document claimed = claim(candidate);
                if (claimed != null && publishAndConfirm(claimed)) confirmed++;
            } catch (RuntimeException error) {
                LOGGER.warn("Quarantine publication candidate deferred: {}", error.getClass().getSimpleName());
            }
        }
        return confirmed;
    }

    private Document eligibleFilter() {
        return new Document("decision", OBSERVED).append("classification", TENANT_MISMATCH)
                .append("verification", "VERIFIED").append("$or", List.of(
                        new Document("quarantinePublication.state", PENDING),
                        new Document("$and", List.of(new Document("quarantinePublication.state", CLAIMED),
                                new Document("$expr", new Document("$lte", List.of(
                                        "$quarantinePublication.leaseUntil", "$$NOW")))))));
    }

    private Document claim(Document candidate) {
        Object id = candidate.get("_id");
        String identity = candidate.get("quarantinePublication", Document.class).getString("identity");
        if (identity == null || identity.isBlank()) return null;
        String token = UUID.randomUUID().toString();
        Document filter = new Document("_id", id).append("decision", OBSERVED)
                .append("classification", TENANT_MISMATCH).append("verification", "VERIFIED")
                .append("quarantinePublication.identity", identity)
                .append("$or", List.of(new Document("quarantinePublication.state", PENDING),
                        new Document("$and", List.of(new Document("quarantinePublication.state", CLAIMED),
                                new Document("$expr", new Document("$lte", List.of(
                                        "$quarantinePublication.leaseUntil", "$$NOW")))))));
        Document fields = new Document("quarantinePublication.state", CLAIMED)
                .append("quarantinePublication.claimToken", new Document("$literal", token))
                .append("quarantinePublication.claimFence", new Document("$add", List.of(
                        new Document("$ifNull", List.of("$quarantinePublication.claimFence", 0)), 1)))
                .append("quarantinePublication.leaseUntil", new Document("$dateAdd", new Document("startDate", "$$NOW")
                        .append("unit", "millisecond").append("amount", leaseMillis)))
                .append("quarantinePublication.claimedAt", "$$NOW");
        return mongo.getCollection(AUDIT_COLLECTION).withWriteConcern(WriteConcern.MAJORITY)
                .findOneAndUpdate(filter, List.of(new Document("$set", fields)),
                        new com.mongodb.client.model.FindOneAndUpdateOptions()
                                .returnDocument(com.mongodb.client.model.ReturnDocument.AFTER));
    }

    private boolean publishAndConfirm(Document audit) {
        Document obligation = audit.get("quarantinePublication", Document.class);
        String identity = obligation.getString("identity");
        Document source = obligation.get("source", Document.class);
        if (source == null) source = audit.get("_id", Document.class);
        String token = obligation.getString("claimToken");
        Object fence = obligation.get("claimFence");
        if (source == null || token == null || !(fence instanceof Number)) return false;
        String payload;
        try {
            payload = mapper.writeValueAsString(Map.of("identity", identity, "reason", TENANT_MISMATCH,
                    "source", Map.of("stream", source.getString("stream"), "group", source.getString("group"),
                            "messageId", source.getString("messageId"))));
        } catch (JsonProcessingException error) {
            throw new IllegalStateException("Unable to serialize minimal quarantine record", error);
        }
        if (!publisher.publish(TerminalStreamPublisher.QUARANTINE_STREAM, identity, payload, aofTimeoutMillis)) return false;
        Object id = audit.get("_id");
        Document filter = new Document("_id", id).append("decision", OBSERVED)
                .append("classification", TENANT_MISMATCH).append("verification", "VERIFIED")
                .append("quarantinePublication.identity", identity).append("quarantinePublication.state", CLAIMED)
                .append("quarantinePublication.claimToken", token).append("quarantinePublication.claimFence", fence);
        var result = mongo.getCollection(AUDIT_COLLECTION).withWriteConcern(WriteConcern.MAJORITY).updateOne(filter,
                new Document("$set", new Document("quarantinePublication.state", CONFIRMED)
                        .append("quarantinePublication.confirmedAt", new java.util.Date())));
        if (result.wasAcknowledged() && result.getMatchedCount() == 1) return true;
        Document resolved = mongo.getCollection(AUDIT_COLLECTION).withReadConcern(ReadConcern.MAJORITY)
                .find(new Document("_id", id).append("quarantinePublication.identity", identity)
                        .append("quarantinePublication.state", CONFIRMED)).first();
        return resolved != null;
    }
}
