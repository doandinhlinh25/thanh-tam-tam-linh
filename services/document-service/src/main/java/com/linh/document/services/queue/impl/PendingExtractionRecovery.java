package com.linh.document.services.queue.impl;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.linh.document.constants.DocumentContract;
import com.linh.document.repository.DocumentsRepository;
import com.linh.document.repository.ExtractionAttemptsRepository;
import com.linh.document.utils.IngestionJobIds;
import java.util.UUID;
import java.math.BigInteger;
import org.bson.Document;
import org.springframework.data.mongodb.core.MongoTemplate;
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
import org.springframework.data.redis.connection.stream.ReadOffset;
import org.springframework.data.redis.connection.stream.StreamOffset;
import org.springframework.data.redis.connection.stream.StreamReadOptions;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;

/** Only recover this consumer's deliveries. Recovery alone has no ACK capability. */
@Configuration(proxyBeanMethods = false)
@EnableScheduling
@ConditionalOnProperty(name = "document.extraction.pending-recovery.enabled", havingValue = "true")
class PendingExtractionRecovery {
    private static final Logger LOGGER = LoggerFactory.getLogger(PendingExtractionRecovery.class);
    private static final long MIN_DELAY_MS = 1000;
    private static final long MAX_DELAY_MS = 300000;
    private static final int MAX_BATCH = 100;
    private static final int PREPARED_EVENT_VERSION = 2;
    private static final BigInteger MAX_SEQUENCE = BigInteger.ONE.shiftLeft(64).subtract(BigInteger.ONE);
    private final StringRedisTemplate redis;
    private final MongoTemplate mongo;
    private final ObjectMapper mapper = new ObjectMapper();
    private final RedisExtractionWorker worker;
    private final DocumentExtractionProcessor processor;
    private final Consumer consumer;
    private final String group;
    private final int batchSize;
    private final long minIdleMs;
    private String cursor;
    private String scanEnd;
    private SafeExtractionAcknowledger acknowledger;

    Consumer consumer() { return consumer; }

    synchronized void enableAcknowledgements(SafeExtractionAcknowledger ack) {
        this.acknowledger = ack;
    }

    PendingExtractionRecovery(StringRedisTemplate redis, MongoTemplate mongo, RedisExtractionWorker worker, DocumentExtractionProcessor processor,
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
        this.mongo = mongo;
        this.worker = worker;
        this.processor = processor;
        this.consumer = Consumer.from(group, owner);
        this.group = group;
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
            if (scanEnd == null) {
                var summary = redis.opsForStream().pending(DocumentContract.INGEST_STREAM, group);
                if (summary == null || summary.getTotalPendingMessages() == 0) return;
                // Freeze the end of this pass so a growing pending list cannot prevent wrapping.
                scanEnd = summary.maxMessageId();
                if (scanEnd == null) return;
            }
            Range<String> range = cursor == null ? Range.leftUnbounded(Range.Bound.inclusive(scanEnd))
                    : Range.of(Range.Bound.exclusive(cursor), Range.Bound.inclusive(scanEnd));
            PendingMessages pending = redis.opsForStream().pending(DocumentContract.INGEST_STREAM, consumer, range, batchSize);
            if (pending == null || pending.isEmpty()) { cursor = null; scanEnd = null; return; }
            PendingMessage entry;
            List<MapRecord<String, String, String>> records;
            for (int index = 0; index < pending.size(); index++) {
                entry = pending.get(index);
                cursor = entry.getIdAsString();
                if (entry.getElapsedTimeSinceLastDelivery().toMillis() < minIdleMs) continue;
                try {
                    records = redis.<String, String>opsForStream().read(consumer, StreamReadOptions.empty().count(1),
                            StreamOffset.create(DocumentContract.INGEST_STREAM, ReadOffset.from(previousId(cursor))));
                    if (records != null && records.size() == 1 && cursor.equals(records.get(0).getId().getValue())) {
                        var record = records.get(0);
                        if (acknowledger != null && (acknowledger.acknowledgeCommitted(record, group)
                                || acknowledger.acknowledgeTerminal(record, group))) continue;
                        if (!eligible(record)) continue;
                        // A fresh owner gives each retry a distinct reservation identity. The reservation service
                        // atomically checks the lease, retry deadline, fencing and attempt budget.
                        new RedisExtractionStreamListener(worker, processor, group,
                                consumer.getName() + ":" + UUID.randomUUID(), acknowledger).onMessage(record);
                    }
                } catch (RuntimeException error) {
                    LOGGER.warn("Pending extraction requires reconciliation: {}", error.getClass().getSimpleName());
                }
            }
            if (pending.size() < batchSize || scanEnd.equals(cursor)) { cursor = null; scanEnd = null; }
        } catch (RuntimeException error) {
            LOGGER.warn("Pending extraction scan unavailable: {}", error.getClass().getSimpleName());
        }
    }

    private String previousId(String id) {
        String[] parts = id.split("-", -1);
        if (parts.length != 2) throw new IllegalArgumentException("Invalid stream identity");
        BigInteger milliseconds = new BigInteger(parts[0]);
        BigInteger sequence = new BigInteger(parts[1]);
        if (milliseconds.signum() < 0 || sequence.signum() < 0 || sequence.compareTo(MAX_SEQUENCE) > 0) {
            throw new IllegalArgumentException("Invalid stream identity");
        }
        if (sequence.signum() > 0) return milliseconds + "-" + sequence.subtract(BigInteger.ONE);
        if (milliseconds.signum() > 0) return milliseconds.subtract(BigInteger.ONE) + "-" + MAX_SEQUENCE;
        throw new IllegalArgumentException("Invalid stream identity");
    }

    private boolean eligible(MapRecord<String, String, String> message) {
        try {
            JsonNode event = mapper.readTree(message.getValue().get("payload"));
            if (event == null || !event.isObject() || !DocumentContract.INGEST_EVENT.equals(event.path("event").asText())
                    || !event.path("eventVersion").isIntegralNumber() || !event.path("eventVersion").canConvertToInt()
                    || !event.path("documentVersion").isInt()) return false;
            int eventVersion = event.path("eventVersion").asInt();
            if (eventVersion != DocumentContract.EVENT_VERSION && eventVersion != PREPARED_EVENT_VERSION) return false;
            String job = event.path("jobId").asText();
            String tenant = event.path("tenantId").asText();
            String document = event.path("documentId").asText();
            int version = event.path("documentVersion").asInt();
            if (tenant.isBlank() || document.isBlank() || version <= 0 || !IngestionJobIds.forIdentity(document, version).equals(job)) {
                return false;
            }
            Document identity = new Document("_id", job).append("tenantId", tenant).append("documentId", document)
                    .append("documentVersion", version);
            String attempt = null;
            if (eventVersion == PREPARED_EVENT_VERSION) {
                if (!event.path("attemptId").isTextual() || event.path("attemptId").asText().isBlank()) return false;
                attempt = event.path("attemptId").asText();
                identity.append("preparedAttemptId", attempt);
            }
            Document source = new Document("stream", DocumentContract.INGEST_STREAM).append("group", group)
                    .append("messageId", message.getId().getValue());
            Document expired = new Document("state", "PROCESSING").append("reservationSource", source)
                    .append("preparedAttemptId", new Document("$exists", false))
                    .append("commitPhase", new Document("$ne", "PREPARED"))
                    .append("attemptCount", new Document("$gte", 1).append("$lt", 5))
                    .append("$expr", new Document("$and", List.of(
                            new Document("$lte", List.of("$leaseUntil", "$$NOW")),
                            new Document("$lte", List.of("$nextEligibleAt", "$$NOW")))));
            Document ledger = mongo.getCollection(ExtractionAttemptsRepository.COLLECTION).find(new Document(identity)
                    .append("registration", "D03_REGISTERED")
                    .append("$or", List.of(new Document("state", new Document("$in", List.of("REGISTERED", "RETRY_WAIT"))), expired))).first();
            if (ledger == null) return false;
            // The expired branch is bound to this source and checked again atomically by the reservation service.
            if ("PROCESSING".equals(ledger.getString("state"))) return eventVersion == DocumentContract.EVENT_VERSION;
            if (eventVersion == PREPARED_EVENT_VERSION) {
                return mongo.getCollection(DocumentsRepository.INGESTION_INTENTS).find(new Document(identity)
                        .append("retryPublicationId", attempt).append("retryPublicationState", "CONFIRMED")).first() != null;
            }
            if (acknowledger != null && "RETRY_WAIT".equals(ledger.getString("state"))) {
                // A storage retry retains PROCESSING projections. Only the recorded source may resume it.
                String reservation = ledger.getString("reservationId");
                Object fence = ledger.get("fencingToken");
                if (reservation == null || fence == null || !source.equals(ledger.get("reservationSource"))
                        || !reservation.equals(ledger.get("retryFailureReservationId"))
                        || !fence.equals(ledger.get("retryFailureFencingToken"))
                        || !"FENCED".equals(ledger.get("commitPhase"))) return false;
                var retry = new Document("_id", source).append("tenantId", tenant).append("documentId", document)
                        .append("documentVersion", version).append("jobId", job).append("decision", "OBSERVED")
                        .append("retryDecision.outcome", "RETRY_WAIT").append("retryDecision.reservationId", reservation)
                        .append("retryDecision.fencingToken", fence);
                // The reservation transaction rechecks nextEligibleAt against Mongo server time.
                return mongo.getCollection("extraction_message_audit").find(retry).first() != null;
            }
            Document unresolved = mongo.getCollection("extraction_message_audit").find(new Document("_id", source)
                    .append("tenantId", tenant).append("documentId", document).append("documentVersion", version)
                    .append("jobId", job).append("decision", "OBSERVED")
                    .append("classification", new Document("$in", List.of("DOCUMENT_MISSING", "FUTURE_DOCUMENT_VERSION",
                            "DOCUMENT_DELETING", "DOCUMENT_STATE_UNKNOWN", "DOCUMENT_PRESENT")))).first();
            if (unresolved == null) {
                // XREADGROUP can succeed before the first audit write. Never replace an unrelated decision.
                if (acknowledger == null || !"REGISTERED".equals(ledger.getString("state"))) return false;
                var prior = mongo.getCollection("extraction_message_audit").find(new Document("_id", source)).first();
                if (prior != null && (!"OBSERVED".equals(prior.get("decision")) || prior.get("classification") != null
                        || !tenant.equals(prior.get("tenantId")) || !document.equals(prior.get("documentId"))
                        || !job.equals(prior.get("jobId")) || !Integer.valueOf(version).equals(prior.get("documentVersion"))))
                    return false;
            }
            if (unresolved == null || "DOCUMENT_PRESENT".equals(unresolved.getString("classification"))) {
                // Initial publication can arrive before markQueued. Retry only after both projections are queued.
                Document queued = new Document("tenantId", tenant).append("documentVersion", version).append("status", "QUEUED");
                return mongo.getCollection(DocumentsRepository.DOCUMENTS).find(new Document(queued).append("_id", document)).first() != null
                        && mongo.getCollection(DocumentsRepository.JOBS).find(new Document(queued).append("_id", job)
                                .append("documentId", document)).first() != null;
            }
            return true;
        } catch (RuntimeException | java.io.IOException error) {
            LOGGER.warn("Pending extraction identity needs reconciliation: {}", error.getClass().getSimpleName());
            return false;
        }
    }
}
