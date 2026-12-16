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

/** Publishes durable terminal decisions and confirms them after Redis AOF durability. */
@Configuration(proxyBeanMethods = false)
@EnableScheduling
@ConditionalOnProperty(name = "document.terminal.publication.enabled", havingValue = "true")
final class TerminalPublicationDispatcher {
    private static final Logger LOGGER = LoggerFactory.getLogger(TerminalPublicationDispatcher.class);
    private static final String INTENTS = DocumentsRepository.INGESTION_INTENTS;
    private static final String PENDING = "PENDING";
    private static final String CLAIMED = "CLAIMED";
    private static final String CONFIRMED = "CONFIRMED";
    private static final Set<String> ALLOWED_REASONS = Set.of(
            "PDF_INVALID", "PDF_NO_TEXT", "CHECKSUM_MISMATCH", "RETRY_EXHAUSTED");
    private final MongoTemplate mongo;
    private final TerminalStreamPublisher publisher;
    private final ObjectMapper mapper;
    private final int batchSize;
    private final long leaseMillis;
    private final long aofTimeoutMillis;

    TerminalPublicationDispatcher(MongoTemplate mongo, StringRedisTemplate redis, ObjectMapper mapper,
            @Value("${document.terminal.publication.batch-size:20}") int batchSize,
            @Value("${document.terminal.publication.lease-ms:30000}") long leaseMillis,
            @Value("${document.terminal.publication.aof-timeout-ms:3000}") long aofTimeoutMillis) {
        if (mongo == null || redis == null || mapper == null || batchSize < 1 || batchSize > 100
                || leaseMillis < 1000 || aofTimeoutMillis < 1) {
            throw new IllegalArgumentException("Invalid terminal publication configuration");
        }
        this.mongo = mongo;
        this.publisher = new TerminalStreamPublisher(redis);
        this.mapper = mapper;
        this.batchSize = batchSize;
        this.leaseMillis = leaseMillis;
        this.aofTimeoutMillis = aofTimeoutMillis;
    }

    @Scheduled(fixedDelayString = "${document.terminal.publication.delay-ms:30000}")
    void scan() {
        try {
            dispatchPending(batchSize);
        } catch (RuntimeException error) {
            LOGGER.warn("Terminal publication scan deferred: {}", error.getClass().getSimpleName());
        }
    }

    int dispatchPending(int limit) {
        if (limit < 1 || limit > batchSize) throw new IllegalArgumentException("Invalid terminal publication batch size");
        List<Document> candidates = mongo.getCollection(INTENTS).withReadConcern(ReadConcern.MAJORITY)
                .find(eligibleFilter()).limit(limit).into(new java.util.ArrayList<>());
        int confirmed = 0;
        for (Document candidate : candidates) {
            try {
                Document claimed = claim(candidate);
                if (claimed != null && publishAndConfirm(claimed)) confirmed++;
            } catch (RuntimeException error) {
                LOGGER.warn("Terminal publication candidate deferred: {}", error.getClass().getSimpleName());
            }
        }
        return confirmed;
    }

    private Document eligibleFilter() {
        return new Document("terminalPublication.identity", new Document("$type", "string"))
                .append("terminalPublication.reason", new Document("$in", ALLOWED_REASONS))
                .append("$or", List.of(new Document("terminalPublication.state", PENDING),
                        new Document("$and", List.of(new Document("terminalPublication.state", CLAIMED),
                                new Document("$expr", new Document("$lte", List.of(
                                        "$terminalPublication.leaseUntil", "$$NOW")))))));
    }

    private Document claim(Document candidate) {
        Document obligation = candidate.get("terminalPublication", Document.class);
        String identity = obligation == null ? null : obligation.getString("identity");
        String reason = obligation == null ? null : obligation.getString("reason");
        if (identity == null || identity.isBlank() || !ALLOWED_REASONS.contains(reason)) return null;
        String token = UUID.randomUUID().toString();
        Document filter = new Document("_id", candidate.get("_id")).append("terminalPublication.identity", identity)
                .append("terminalPublication.reason", reason).append("$or", List.of(
                        new Document("terminalPublication.state", PENDING),
                        new Document("$and", List.of(new Document("terminalPublication.state", CLAIMED),
                                new Document("$expr", new Document("$lte", List.of(
                                        "$terminalPublication.leaseUntil", "$$NOW")))))));
        Document fields = new Document("terminalPublication.state", CLAIMED)
                .append("terminalPublication.claimToken", new Document("$literal", token))
                .append("terminalPublication.claimFence", new Document("$add", List.of(
                        new Document("$ifNull", List.of("$terminalPublication.claimFence", 0)), 1)))
                .append("terminalPublication.leaseUntil", new Document("$dateAdd", new Document("startDate", "$$NOW")
                        .append("unit", "millisecond").append("amount", leaseMillis)))
                .append("terminalPublication.claimedAt", "$$NOW");
        return mongo.getCollection(INTENTS).withWriteConcern(WriteConcern.MAJORITY)
                .findOneAndUpdate(filter, List.of(new Document("$set", fields)),
                        new com.mongodb.client.model.FindOneAndUpdateOptions()
                                .returnDocument(com.mongodb.client.model.ReturnDocument.AFTER));
    }

    private boolean publishAndConfirm(Document intent) {
        Document obligation = intent.get("terminalPublication", Document.class);
        String identity = obligation.getString("identity");
        String reason = obligation.getString("reason");
        Document source = obligation.get("source", Document.class);
        String tenant = obligation.getString("tenantId");
        String document = obligation.getString("documentId");
        Integer version = obligation.getInteger("documentVersion");
        String job = obligation.getString("jobId");
        String reservation = obligation.getString("reservationId");
        String token = obligation.getString("claimToken");
        Object fence = obligation.get("claimFence");
        if (!valid(identity, reason, source, tenant, document, version, job, reservation, token, fence)) return false;
        Map<String, Object> record = Map.of("identity", identity, "reason", reason,
                "source", Map.of("namespace", source.getString("namespace"), "stream", source.getString("stream"),
                        "group", source.getString("group"), "messageId", source.getString("messageId")),
                "tenantId", tenant, "documentId", document, "documentVersion", version, "jobId", job,
                "reservationId", reservation);
        String payload;
        try {
            payload = mapper.writeValueAsString(record);
        } catch (JsonProcessingException error) {
            throw new IllegalStateException("Unable to serialize minimal terminal record", error);
        }
        if (!publisher.publish(TerminalStreamPublisher.TERMINAL_STREAM, identity, payload, aofTimeoutMillis)) return false;
        Document filter = new Document("_id", intent.get("_id")).append("terminalPublication.identity", identity)
                .append("terminalPublication.state", CLAIMED).append("terminalPublication.claimToken", token)
                .append("terminalPublication.claimFence", fence);
        var result = mongo.getCollection(INTENTS).withWriteConcern(WriteConcern.MAJORITY).updateOne(filter,
                new Document("$set", new Document("terminalPublication.state", CONFIRMED)
                        .append("terminalPublication.confirmedAt", new java.util.Date())));
        if (result.wasAcknowledged() && result.getMatchedCount() == 1) return true;
        Document resolved = mongo.getCollection(INTENTS).withReadConcern(ReadConcern.MAJORITY)
                .find(new Document("_id", intent.get("_id")).append("terminalPublication.identity", identity)
                        .append("terminalPublication.state", CONFIRMED)).first();
        return resolved != null;
    }

    private boolean valid(String identity, String reason, Document source, String tenant, String document,
            Integer version, String job, String reservation, String token, Object fence) {
        return identity != null && !identity.isBlank() && reason != null && !reason.isBlank() && source != null
                && nonblank(source.getString("namespace")) && nonblank(source.getString("stream"))
                && nonblank(source.getString("group")) && nonblank(source.getString("messageId"))
                && nonblank(tenant) && nonblank(document) && version != null && version > 0
                && nonblank(job) && nonblank(reservation) && nonblank(token) && fence instanceof Number;
    }

    private boolean nonblank(String value) {
        return value != null && !value.isBlank();
    }
}
