package com.linh.document.services.queue.impl;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.mongodb.ReadConcern;
import com.mongodb.WriteConcern;
import com.linh.document.repository.DocumentsRepository;
import java.util.List;
import java.util.Map;
import java.util.Set;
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

/** Dispatches only durable, policy-classified extraction failures to the dead-letter stream. */
@Configuration(proxyBeanMethods = false)
@EnableScheduling
@ConditionalOnProperty(name = "document.terminal.dlq.enabled", havingValue = "true")
final class DeadLetterPublicationDispatcher {
    private static final Logger LOGGER = LoggerFactory.getLogger(DeadLetterPublicationDispatcher.class);
    private static final String INTENTS = DocumentsRepository.INGESTION_INTENTS;
    private static final Set<String> ALLOWED_REASONS = Set.of("PDF_INVALID", "PDF_NO_TEXT", "CHECKSUM_MISMATCH", "RETRY_EXHAUSTED");
    private static final String PENDING = "PENDING";
    private static final String CLAIMED = "CLAIMED";
    private static final String CONFIRMED = "CONFIRMED";
    private final MongoTemplate mongo;
    private final TerminalStreamPublisher publisher;
    private final ObjectMapper mapper;
    private final int batchSize;
    private final long leaseMillis;
    private final long aofTimeoutMillis;

    DeadLetterPublicationDispatcher(MongoTemplate mongo, StringRedisTemplate redis, ObjectMapper mapper,
            @Value("${document.terminal.dlq.batch-size:20}") int batchSize,
            @Value("${document.terminal.dlq.lease-ms:30000}") long leaseMillis,
            @Value("${document.terminal.dlq.aof-timeout-ms:3000}") long aofTimeoutMillis) {
        if (mongo == null || redis == null || mapper == null || batchSize < 1 || batchSize > 100
                || leaseMillis < 1000 || aofTimeoutMillis < 1) throw new IllegalArgumentException("Invalid DLQ dispatcher configuration");
        this.mongo = mongo;
        this.publisher = new TerminalStreamPublisher(redis);
        this.mapper = mapper;
        this.batchSize = batchSize;
        this.leaseMillis = leaseMillis;
        this.aofTimeoutMillis = aofTimeoutMillis;
    }

    @Scheduled(fixedDelayString = "${document.terminal.dlq.delay-ms:30000}")
    void scan() {
        try {
            dispatchPending(batchSize);
        } catch (RuntimeException error) {
            LOGGER.warn("DLQ publication scan deferred: {}", error.getClass().getSimpleName());
        }
    }

    int dispatchPending(int limit) {
        if (limit < 1 || limit > batchSize) throw new IllegalArgumentException("Invalid DLQ batch size");
        List<Document> intents = mongo.getCollection(INTENTS).withReadConcern(ReadConcern.MAJORITY)
                .find(eligibleFilter()).limit(limit).into(new java.util.ArrayList<>());
        int confirmed = 0;
        for (Document intent : intents) {
            try {
                Document claimed = claim(intent);
                if (claimed != null && publishAndConfirm(claimed)) confirmed++;
            } catch (RuntimeException error) {
                LOGGER.warn("DLQ publication candidate deferred: {}", error.getClass().getSimpleName());
            }
        }
        return confirmed;
    }

    private Document eligibleFilter() {
        return new Document("deadLetterPublication.reason", new Document("$in", ALLOWED_REASONS))
                .append("$or", List.of(new Document("deadLetterPublication.state", PENDING),
                        new Document("$and", List.of(new Document("deadLetterPublication.state", CLAIMED),
                                new Document("$expr", new Document("$lte", List.of(
                                        "$deadLetterPublication.leaseUntil", "$$NOW")))))));
    }

    private Document claim(Document candidate) {
        Document obligation = candidate.get("deadLetterPublication", Document.class);
        String identity = obligation.getString("identity");
        if (identity == null || identity.isBlank() || !ALLOWED_REASONS.contains(obligation.getString("reason"))) return null;
        String token = UUID.randomUUID().toString();
        Document filter = new Document("_id", candidate.get("_id"))
                .append("deadLetterPublication.identity", identity).append("deadLetterPublication.reason", obligation.getString("reason"))
                .append("$or", List.of(new Document("deadLetterPublication.state", PENDING),
                        new Document("$and", List.of(new Document("deadLetterPublication.state", CLAIMED),
                                new Document("$expr", new Document("$lte", List.of(
                                        "$deadLetterPublication.leaseUntil", "$$NOW")))))));
        Document fields = new Document("deadLetterPublication.state", CLAIMED)
                .append("deadLetterPublication.claimToken", new Document("$literal", token))
                .append("deadLetterPublication.claimFence", new Document("$add", List.of(
                        new Document("$ifNull", List.of("$deadLetterPublication.claimFence", 0)), 1)))
                .append("deadLetterPublication.leaseUntil", new Document("$dateAdd", new Document("startDate", "$$NOW")
                        .append("unit", "millisecond").append("amount", leaseMillis)))
                .append("deadLetterPublication.claimedAt", "$$NOW");
        return mongo.getCollection(INTENTS).withWriteConcern(WriteConcern.MAJORITY)
                .findOneAndUpdate(filter, List.of(new Document("$set", fields)),
                        new com.mongodb.client.model.FindOneAndUpdateOptions()
                                .returnDocument(com.mongodb.client.model.ReturnDocument.AFTER));
    }

    private boolean publishAndConfirm(Document intent) {
        Document obligation = intent.get("deadLetterPublication", Document.class);
        String identity = obligation.getString("identity");
        String reason = obligation.getString("reason");
        Document source = obligation.get("source", Document.class);
        String token = obligation.getString("claimToken");
        Object fence = obligation.get("claimFence");
        if (!ALLOWED_REASONS.contains(reason) || identity == null || source == null || token == null
                || !(fence instanceof Number)) return false;
        Map<String, Object> record = Map.of("identity", identity, "reason", reason,
                "source", Map.of("namespace", source.getString("namespace"), "stream", source.getString("stream"),
                        "group", source.getString("group"), "messageId", source.getString("messageId")),
                "tenantId", obligation.getString("tenantId"), "documentId", obligation.getString("documentId"),
                "documentVersion", obligation.getInteger("documentVersion"), "jobId", obligation.getString("jobId"),
                "reservationId", obligation.getString("reservationId"));
        String payload;
        try {
            payload = mapper.writeValueAsString(record);
        } catch (JsonProcessingException error) {
            throw new IllegalStateException("Unable to serialize minimal DLQ record", error);
        }
        if (!publisher.publish(TerminalStreamPublisher.DEAD_LETTER_STREAM, identity, payload, aofTimeoutMillis)) return false;
        Object id = intent.get("_id");
        Document filter = new Document("_id", id).append("deadLetterPublication.identity", identity)
                .append("deadLetterPublication.state", CLAIMED).append("deadLetterPublication.claimToken", token)
                .append("deadLetterPublication.claimFence", fence);
        var result = mongo.getCollection(INTENTS).withWriteConcern(WriteConcern.MAJORITY).updateOne(filter,
                new Document("$set", new Document("deadLetterPublication.state", CONFIRMED)
                        .append("deadLetterPublication.confirmedAt", new java.util.Date())));
        if (result.wasAcknowledged() && result.getMatchedCount() == 1) return true;
        Document resolved = mongo.getCollection(INTENTS).withReadConcern(ReadConcern.MAJORITY)
                .find(new Document("_id", id).append("deadLetterPublication.identity", identity)
                        .append("deadLetterPublication.state", CONFIRMED)).first();
        return resolved != null;
    }
}
