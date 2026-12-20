package com.linh.document.repository;

import com.mongodb.MongoWriteException;
import com.mongodb.ReadConcern;
import com.mongodb.WriteConcern;
import java.nio.charset.StandardCharsets;
import java.util.Date;
import java.util.List;
import java.util.UUID;
import org.bson.Document;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.stereotype.Repository;

/** Quan sát source message bền vững; observation không cho phép ACK. */
@Repository
public class ExtractionMessageAuditRepository {
    private static final String COLLECTION = "extraction_message_audit";
    private static final String NAMESPACE = "document-service";
    private final MongoTemplate mongo;

    /** @param mongo Document database */
    public ExtractionMessageAuditRepository(MongoTemplate mongo) { this.mongo = mongo; }

    /**
     * Ghi observation bất biến; identity trùng với business khác bị từ chối.
     * @param stream source stream
     * @param group source group
     * @param messageId source message ID
     * @param tenant tenant được khai báo trong message
     * @param document document được khai báo
     * @param version phiên bản được khai báo
     * @param job logical job được khai báo
     */
    public void observe(String stream, String group, String messageId, String tenant, String document, int version, String job) {
        observeInNamespace(NAMESPACE, stream, group, messageId, tenant, document, version, job);
    }

    /**
     * Ghi nhận trạng thái document quan sát bằng majority read, không tạo quyết định terminal.
     * @param stream source stream
     * @param group consumer group
     * @param messageId source message
     * @param tenant tenant khai báo
     * @param document document khai báo
     * @param version phiên bản khai báo
     * @param job logical job
     */
    public void classifyDocument(String stream, String group, String messageId, String tenant,
            String document, int version, String job) {
        Document actual = mongo.getCollection(DocumentsRepository.DOCUMENTS).withReadConcern(ReadConcern.MAJORITY)
                .find(new Document("_id", document)).first();
        String classification = "DOCUMENT_MISSING";
        String verified = "UNVERIFIED";
        if (actual != null) {
            String actualTenant = actual.getString("tenantId");
            Object actualVersion = actual.get("documentVersion");
            String status = actual.getString("status");
            if (actualTenant == null || actualTenant.isBlank()) {
                classification = "DOCUMENT_STATE_UNKNOWN";
            } else if (!actualTenant.equals(tenant)) {
                classification = "TENANT_MISMATCH";
                verified = "VERIFIED";
            } else if (!(actualVersion instanceof Number)) {
                classification = "DOCUMENT_STATE_UNKNOWN";
            } else if (((Number) actualVersion).longValue() > version) {
                classification = "STALE_DOCUMENT_VERSION";
                verified = "VERIFIED";
            } else if (((Number) actualVersion).longValue() < version) {
                classification = "FUTURE_DOCUMENT_VERSION";
            } else if ("DELETED".equals(status)) {
                classification = "DOCUMENT_DELETED";
                verified = "VERIFIED";
            } else if ("DELETING".equals(status)) {
                classification = "DOCUMENT_DELETING";
                verified = "VERIFIED";
            } else if ("QUEUED".equals(status) || "PROCESSING".equals(status) || "UPLOADED".equals(status)
                    || "RETRY_PENDING".equals(status) || ("COMPLETED".equals(status)
                    && "READY".equals(actual.getString("indexStatus")))) {
                classification = "DOCUMENT_PRESENT";
                verified = "VERIFIED";
            } else {
                classification = "DOCUMENT_STATE_UNKNOWN";
            }
        }
        Document id = new Document("stream", stream).append("group", group).append("messageId", messageId);
        Document filter = new Document("_id", id).append("tenantId", tenant).append("documentId", document)
                .append("documentVersion", version).append("jobId", job).append("decision", "OBSERVED");
        Document observation = new Document("classification", classification).append("verification", verified);
        Document fields = new Document("classification", classification).append("verification", verified)
                .append("classificationObservedAt", "$$NOW")
                .append("classifications", new Document("$setUnion", List.of(
                        new Document("$ifNull", List.of("$classifications", List.of())), List.of(observation))));
        if ("TENANT_MISMATCH".equals(classification) && "VERIFIED".equals(verified)) {
            Document quarantine = new Document("identity", quarantineIdentity(stream, group, messageId))
                    .append("state", "PENDING").append("reason", "TENANT_MISMATCH")
                    .append("source", id).append("createdAt", "$$NOW");
            fields.append("quarantinePublication", new Document("$ifNull", List.of("$quarantinePublication", quarantine)));
        }
        var result = mongo.getCollection(COLLECTION).withWriteConcern(WriteConcern.MAJORITY)
                .updateOne(filter, List.of(new Document("$set", fields)));
        if (!result.wasAcknowledged()) {
            throw new IllegalStateException("Source classification requires reconciliation");
        }
        if (result.getMatchedCount() == 1) return;
        Document terminalIdentity = new Document("_id", id).append("tenantId", tenant).append("documentId", document)
                .append("documentVersion", version).append("jobId", job)
                .append("decision", new Document("$in", List.of("EXTRACTION_COMMITTED", "TERMINAL")));
        if (mongo.getCollection(COLLECTION).withReadConcern(ReadConcern.MAJORITY).find(terminalIdentity).first() == null) {
            throw new IllegalStateException("Source classification requires reconciliation");
        }
    }

    /**
     * Commits a source-bound SKIPPED decision for a verified stale or deleted D03 document.
     * The temporary document write makes a concurrent lifecycle transition conflict with this transaction.
     * @param stream source stream
     * @param group source consumer group
     * @param messageId source message identity
     * @param tenant verified D03 tenant
     * @param document document identity
     * @param version version carried by the registered job
     * @param job canonical D03 job identity
     * @return true only when the durable terminal decision is confirmed
     */
    public boolean decideVerifiedLifecycleSkip(String stream, String group, String messageId, String tenant,
            String document, int version, String job) {
        if (!valid(stream) || !valid(group) || !valid(messageId) || !valid(tenant) || !valid(document)
                || version <= 0 || !valid(job)) return false;
        var factory = mongo.getMongoDatabaseFactory();
        try (var session = factory.getSession(com.mongodb.ClientSessionOptions.builder().build())) {
            session.startTransaction(com.mongodb.TransactionOptions.builder().readConcern(ReadConcern.SNAPSHOT)
                    .writeConcern(WriteConcern.MAJORITY).readPreference(com.mongodb.ReadPreference.primary()).build());
            try {
                var database = factory.getMongoDatabase();
                Document source = new Document("stream", stream).append("group", group).append("messageId", messageId);
                Document auditId = new Document("_id", source).append("tenantId", tenant).append("documentId", document)
                        .append("documentVersion", version).append("jobId", job);
                Document audit = database.getCollection(COLLECTION).find(session, auditId).first();
                Document existingDecision = audit == null ? null : audit.get("terminalDecision", Document.class);
                String existingReason = existingDecision == null ? null : existingDecision.getString("reason");
                if (audit != null && "TERMINAL".equals(audit.getString("decision"))
                        && existingDecision != null && "VERIFIED".equals(existingDecision.getString("verification"))) {
                    boolean sameSkip = "SKIPPED".equals(existingDecision.getString("outcome"))
                            && existingReason != null
                            && List.of("STALE_DOCUMENT_VERSION", "DOCUMENT_DELETED").contains(existingReason);
                    session.commitTransaction();
                    return sameSkip;
                }
                if (audit == null || !"OBSERVED".equals(audit.getString("decision"))) {
                    session.commitTransaction();
                    return false;
                }
                Document actual = database.getCollection(DocumentsRepository.DOCUMENTS)
                        .find(session, new Document("_id", document)).first();
                if (actual == null || !tenant.equals(actual.getString("tenantId"))
                        || !(actual.get("documentVersion") instanceof Number actualVersion)
                        || actual.getString("status") == null) {
                    session.commitTransaction();
                    return false;
                }
                int currentVersion = actualVersion.intValue();
                String status = actual.getString("status");
                String reason = currentVersion > version ? "STALE_DOCUMENT_VERSION"
                        : currentVersion == version && "DELETED".equals(status) ? "DOCUMENT_DELETED" : null;
                if (reason == null) {
                    session.commitTransaction();
                    return false;
                }
                String guard = UUID.randomUUID().toString();
                Document lifecycleFilter = new Document("_id", document).append("tenantId", tenant)
                        .append("documentVersion", actual.get("documentVersion")).append("status", status);
                var locked = database.getCollection(DocumentsRepository.DOCUMENTS).updateOne(session, lifecycleFilter,
                        new Document("$set", new Document("_d03LifecycleDecisionGuard", guard)));
                if (locked.getMatchedCount() != 1) {
                    session.abortTransaction();
                    return false;
                }
                Date now = new Date();
                Document terminal = new Document("reason", reason).append("outcome", "SKIPPED")
                        .append("verification", "VERIFIED").append("correlationId", lifecycleSkipIdentity(source))
                        .append("at", now);
                var decided = database.getCollection(COLLECTION).updateOne(session,
                        new Document("_id", source).append("tenantId", tenant).append("documentId", document)
                                .append("documentVersion", version).append("jobId", job).append("decision", "OBSERVED"),
                        new Document("$set", new Document("classification", reason).append("verification", "VERIFIED")
                                .append("decision", "TERMINAL").append("terminalDecision", terminal)
                                .append("classificationObservedAt", now)));
                if (decided.getMatchedCount() != 1) {
                    session.abortTransaction();
                    return false;
                }
                var unlocked = database.getCollection(DocumentsRepository.DOCUMENTS).updateOne(session,
                        lifecycleFilter.append("_d03LifecycleDecisionGuard", guard),
                        new Document("$unset", new Document("_d03LifecycleDecisionGuard", "")));
                if (unlocked.getMatchedCount() != 1) {
                    session.abortTransaction();
                    return false;
                }
                session.commitTransaction();
                return true;
            } catch (RuntimeException error) {
                try { session.abortTransaction(); } catch (RuntimeException abortError) { error.addSuppressed(abortError); }
                throw error;
            }
        }
    }

    private String lifecycleSkipIdentity(Document source) {
        String value = String.join("", List.of(NAMESPACE, source.getString("stream"), source.getString("group"),
                source.getString("messageId")).stream().map(part -> part.length() + ":" + part).toList());
        return UUID.nameUUIDFromBytes(value.getBytes(StandardCharsets.UTF_8)).toString();
    }

    private boolean valid(String value) {
        return value != null && !value.isBlank();
    }

    private String quarantineIdentity(String stream, String group, String messageId) {
        String source = String.join("", List.of(NAMESPACE, stream, group, messageId).stream()
                .map(value -> value.length() + ":" + value).toList());
        return UUID.nameUUIDFromBytes(source.getBytes(StandardCharsets.UTF_8)).toString();
    }

    /**
     * Ghi nhận duplicate dựa trên snapshot của ledger, document, job và kết quả đã commit.
     * Kết quả là observation, không phải quyền ACK hoặc khẳng định ownership hiện tại.
     * @param stream source stream
     * @param group consumer group
     * @param messageId source message
     * @param tenant tenant khai báo
     * @param document document khai báo
     * @param version phiên bản khai báo
     * @param job logical job
     * @return classification đã quan sát, hoặc UNKNOWN nếu không đủ bằng chứng
     */
    public String observeDuplicate(String stream, String group, String messageId, String tenant,
            String document, int version, String job) {
        Document source = new Document("stream", stream).append("group", group).append("messageId", messageId);
        var factory = mongo.getMongoDatabaseFactory();
        String classification;
        try (var session = factory.getSession(com.mongodb.ClientSessionOptions.builder().build())) {
            session.startTransaction(com.mongodb.TransactionOptions.builder().readConcern(ReadConcern.SNAPSHOT)
                    .writeConcern(WriteConcern.MAJORITY).readPreference(com.mongodb.ReadPreference.primary()).build());
            try {
                var db = factory.getMongoDatabase();
                Document identity = new Document("_id", job).append("tenantId", tenant).append("documentId", document)
                        .append("documentVersion", version).append("registration", "D03_REGISTERED");
                Document ledger = db.getCollection(ExtractionAttemptsRepository.COLLECTION).find(session, identity).first();
                Document doc = db.getCollection(DocumentsRepository.DOCUMENTS).find(session,
                        new Document("_id", document).append("tenantId", tenant).append("documentVersion", version)
                                .append("$or", List.of(new Document("status", "PROCESSING"),
                                        new Document("status", "COMPLETED").append("indexStatus", "READY")
                                                .append("activeGeneration", ledger == null ? null : ledger.get("reservationId")),
                                        new Document("status", "FAILED").append("indexStatus", "FAILED")
                                                .append("failedGeneration", ledger == null ? null : ledger.get("reservationId"))))).first();
                classification = "DUPLICATE_OUTCOME_UNKNOWN";
                if (ledger != null && doc != null && ledger.get("reservationSource") instanceof Document ownerSource
                        && ledger.get("fencingToken") instanceof Number && ledger.getString("reservationId") != null
                        && ledger.getString("ownerId") != null) {
                    String token = ledger.getString("reservationId");
                    Document jobIdentity = new Document("_id", job).append("tenantId", tenant).append("documentId", document)
                            .append("documentVersion", version).append("status", doc.getString("status")).append("attemptToken", token)
                            .append("ownerId", ledger.getString("ownerId")).append("fencingToken", ledger.get("fencingToken"));
                    if (db.getCollection(DocumentsRepository.JOBS).find(session, jobIdentity).first() != null) {
                        boolean sameSource = ownerSource.equals(source);
                        if ("PROCESSING".equals(ledger.getString("state"))
                                && !"PREPARED".equals(ledger.getString("commitPhase"))) {
                            Document current = new Document(identity).append("state", "PROCESSING").append("reservationId", token)
                                    .append("$expr", new Document("$gt", java.util.List.of("$leaseUntil", "$$NOW")));
                            if (db.getCollection(ExtractionAttemptsRepository.COLLECTION).find(session, current).first() != null) {
                                classification = sameSource ? "SAME_SOURCE_IN_PROGRESS" : "OTHER_SOURCE_IN_PROGRESS";
                            }
                        } else if ("EXTRACTED".equals(ledger.getString("state"))
                                && token.equals(ledger.getString("extractionOperationId"))
                                && ledger.get("extractionPageCount") instanceof Number pageCount
                                && pageCount.longValue() > 0 && doc.get("pageCount") instanceof Number docCount
                                && docCount.longValue() == pageCount.longValue()) {
                            Document pageFilter = new Document("tenantId", tenant).append("documentId", document)
                                    .append("documentVersion", version).append("jobId", job).append("extractionOperationId", token);
                            Document pageScope = new Document("tenantId", tenant).append("documentId", document)
                                    .append("documentVersion", version);
                            Document auditFilter = new Document("_id", ownerSource).append("tenantId", tenant)
                                    .append("documentId", document).append("documentVersion", version).append("jobId", job)
                                    .append("reservationId", token).append("ownerId", ledger.getString("ownerId"))
                                    .append("fencingToken", ledger.get("fencingToken")).append("decision", "EXTRACTION_COMMITTED");
                            if (db.getCollection(ExtractedPagesRepository.COLLECTION).countDocuments(session, pageFilter) == pageCount.longValue()
                                    && db.getCollection(ExtractedPagesRepository.COLLECTION).countDocuments(session, pageScope) == pageCount.longValue()
                                    && db.getCollection(COLLECTION).find(session, auditFilter).first() != null) {
                                classification = sameSource ? "SAME_SOURCE_EXTRACTION_COMMITTED" : "OTHER_SOURCE_EXTRACTION_COMMITTED";
                            }
                        }
                    }
                }
                session.commitTransaction();
            } catch (RuntimeException error) {
                try { session.abortTransaction(); } catch (RuntimeException abort) { error.addSuppressed(abort); }
                throw error;
            }
        }
        Document filter = new Document("_id", source).append("tenantId", tenant).append("documentId", document)
                .append("documentVersion", version).append("jobId", job).append("decision", "OBSERVED");
        Document result = new Document("classification", classification).append("verification",
                "DUPLICATE_OUTCOME_UNKNOWN".equals(classification) ? "UNVERIFIED" : "VERIFIED");
        mongo.getCollection(COLLECTION).withWriteConcern(WriteConcern.MAJORITY).updateOne(filter,
                new Document("$addToSet", new Document("classifications", result))
                        .append("$set", new Document("duplicateObservation", result))
                        .append("$currentDate", new Document("duplicateObservedAt", true)));
        return classification;
    }

    /**
     * Ghi lỗi chưa giải quyết cho đúng reservation; không thay đổi quyết định terminal.
     * @param attempt reservation do worker sở hữu
     * @param reason mã lỗi nội bộ không chứa dữ liệu nhạy cảm
     */
    public void recordUnresolved(Document attempt, String reason) {
        if (!java.util.Set.of("STORAGE_UNRESOLVED", "STORAGE_CONNECTION_UNAVAILABLE", "CHECKSUM_MISMATCH", "PDF_INVALID", "PDF_NO_TEXT",
                "COMMIT_OUTCOME_UNKNOWN", "COMMIT_UNRESOLVED").contains(reason)) {
            throw new IllegalArgumentException("Invalid unresolved audit reason");
        }
        Document source = attempt.get("reservationSource", Document.class);
        if (source == null) throw new IllegalArgumentException("Reservation source required");
        Document filter = new Document("_id", source).append("tenantId", attempt.getString("tenantId"))
                .append("documentId", attempt.getString("documentId")).append("documentVersion", attempt.get("documentVersion"))
                .append("jobId", attempt.getString("_id")).append("reservationId", attempt.getString("reservationId"))
                .append("decision", "OBSERVED");
        var result = mongo.getCollection(COLLECTION).withWriteConcern(WriteConcern.MAJORITY).updateOne(filter,
                new Document("$addToSet", new Document("unresolvedReasons", reason))
                        .append("$currentDate", new Document("lastUnresolvedAt", true)));
        if (!result.wasAcknowledged() || result.getMatchedCount() != 1) {
            throw new IllegalStateException("Reservation audit requires reconciliation");
        }
    }

    /**
     * Kiểm tra bằng majority read xem đúng source message đã có quyết định commit extraction bền vững.
     * @param stream Redis source stream
     * @param group consumer group
     * @param messageId source message identity
     * @param tenant tenant của operation
     * @param document document của operation
     * @param version phiên bản document
     * @param job logical job
     * @param preparedAttempt prepared identity nếu source là event version 2; null đối với event version 1
     * @return true chỉ khi source audit chứa durable extraction commit đã xác minh
     */
    public boolean hasVerifiedExtractionCommit(String stream, String group, String messageId,
            String tenant, String document, int version, String job, String preparedAttempt) {
        if (stream == null || stream.isBlank() || group == null || group.isBlank()
                || messageId == null || messageId.isBlank() || tenant == null || tenant.isBlank()
                || document == null || document.isBlank() || version <= 0 || job == null || job.isBlank()) {
            return false;
        }
        Document source = new Document("stream", stream).append("group", group).append("messageId", messageId);
        var factory = mongo.getMongoDatabaseFactory();
        try (var session = factory.getSession(com.mongodb.ClientSessionOptions.builder().build())) {
            session.startTransaction(com.mongodb.TransactionOptions.builder().readConcern(ReadConcern.SNAPSHOT)
                    .writeConcern(WriteConcern.MAJORITY).readPreference(com.mongodb.ReadPreference.primary()).build());
            try {
                var database = factory.getMongoDatabase();
                Document auditIdentity = new Document("_id", source).append("tenantId", tenant).append("documentId", document)
                        .append("documentVersion", version).append("jobId", job).append("decision", "EXTRACTION_COMMITTED")
                        .append("verification", "VERIFIED");
                if (preparedAttempt != null) auditIdentity.append("reservationId", preparedAttempt);
                Document audit = database.getCollection(COLLECTION).find(session, auditIdentity).first();
                if (audit == null || !(audit.get("fencingToken") instanceof Number fence)
                        || audit.getString("reservationId") == null || audit.getString("ownerId") == null) {
                    session.commitTransaction();
                    return false;
                }
                String operation = audit.getString("reservationId");
                Document ledger = database.getCollection(ExtractionAttemptsRepository.COLLECTION).find(session,
                        new Document("_id", job).append("tenantId", tenant).append("documentId", document)
                                .append("documentVersion", version).append("registration", "D03_REGISTERED")
                                .append("state", "EXTRACTED").append("reservationId", operation)
                                .append("extractionOperationId", operation).append("ownerId", audit.getString("ownerId"))
                                .append("fencingToken", fence)).first();
                Document actualSource = ledger == null ? null : ledger.get("reservationSource", Document.class);
                Document expectedSource = new Document("stream", stream).append("group", group).append("messageId", messageId);
                Document actualDocument = database.getCollection(DocumentsRepository.DOCUMENTS).find(session,
                        new Document("_id", document).append("tenantId", tenant).append("documentVersion", version)
                                .append("$or", List.of(new Document("status", "PROCESSING"),
                                        new Document("status", "COMPLETED").append("indexStatus", "READY")
                                                .append("activeGeneration", operation),
                                        new Document("status", "FAILED").append("indexStatus", "FAILED")
                                                .append("failedGeneration", operation)))).first();
                if (actualDocument == null) {
                    session.commitTransaction();
                    return false;
                }
                Document actualJob = database.getCollection(DocumentsRepository.JOBS).find(session,
                        new Document("_id", job).append("tenantId", tenant).append("documentId", document)
                                .append("documentVersion", version).append("status", actualDocument.getString("status"))
                                .append("attemptToken", operation).append("ownerId", audit.getString("ownerId"))
                                .append("fencingToken", fence)).first();
                Object pageCountValue = ledger == null ? null : ledger.get("extractionPageCount");
                if (!(pageCountValue instanceof Number pageCount) || pageCount.longValue() <= 0
                        || actualSource == null || !actualSource.equals(expectedSource) || actualDocument == null
                        || !(actualDocument.get("pageCount") instanceof Number documentPages)
                        || documentPages.longValue() != pageCount.longValue() || actualJob == null) {
                    session.commitTransaction();
                    return false;
                }
                Document pages = new Document("tenantId", tenant).append("documentId", document)
                        .append("documentVersion", version).append("jobId", job);
                Document operationPages = new Document(pages).append("extractionOperationId", operation);
                long pageTotal = database.getCollection(ExtractedPagesRepository.COLLECTION)
                        .countDocuments(session, operationPages);
                long scopeTotal = database.getCollection(ExtractedPagesRepository.COLLECTION).countDocuments(session, pages);
                session.commitTransaction();
                return pageTotal == pageCount.longValue() && scopeTotal == pageCount.longValue();
            } catch (RuntimeException error) {
                try { session.abortTransaction(); } catch (RuntimeException abortError) { error.addSuppressed(abortError); }
                throw error;
            }
        }
    }

    /** Checks a verified terminal outcome and every publication obligation before source ACK. */
    public boolean hasConfirmedTerminalObligations(String stream, String group, String messageId,
            String tenant, String document, int version, String job) {
        if (stream == null || stream.isBlank() || group == null || group.isBlank()
                || messageId == null || messageId.isBlank() || tenant == null || tenant.isBlank()
                || document == null || document.isBlank() || version <= 0 || job == null || job.isBlank()) return false;
        Document source = new Document("stream", stream).append("group", group).append("messageId", messageId);
        var factory = mongo.getMongoDatabaseFactory();
        try (var session = factory.getSession(com.mongodb.ClientSessionOptions.builder().build())) {
            session.startTransaction(com.mongodb.TransactionOptions.builder().readConcern(ReadConcern.SNAPSHOT)
                    .writeConcern(WriteConcern.MAJORITY).readPreference(com.mongodb.ReadPreference.primary()).build());
            try {
                var database = factory.getMongoDatabase();
                Document audit = database.getCollection(COLLECTION).find(session,
                        new Document("_id", source).append("tenantId", tenant).append("documentId", document)
                                .append("documentVersion", version).append("jobId", job)).first();
                if (audit == null || !"VERIFIED".equals(audit.getString("verification"))) {
                    session.commitTransaction();
                    return false;
                }
                if ("TENANT_MISMATCH".equals(audit.getString("classification"))) {
                    Document quarantine = audit.get("quarantinePublication", Document.class);
                    boolean confirmed = quarantine != null && "CONFIRMED".equals(quarantine.getString("state"));
                    session.commitTransaction();
                    return confirmed;
                }
                Document terminal = audit.get("terminalDecision", Document.class);
                if (!"TERMINAL".equals(audit.getString("decision")) || terminal == null
                        || !"VERIFIED".equals(terminal.getString("verification"))) {
                    session.commitTransaction();
                    return false;
                }
                String terminalReason = terminal.getString("reason");
                if ("SKIPPED".equals(terminal.getString("outcome")) && terminalReason != null
                        && List.of("STALE_DOCUMENT_VERSION", "DOCUMENT_DELETED").contains(terminalReason)) {
                    boolean sourceMatches = terminal.getString("correlationId") != null
                            && terminal.getString("correlationId").equals(lifecycleSkipIdentity(source));
                    session.commitTransaction();
                    return sourceMatches;
                }
                Document intent = database.getCollection(DocumentsRepository.INGESTION_INTENTS).find(session,
                        new Document("_id", job).append("tenantId", tenant).append("documentId", document)
                                .append("documentVersion", version)).first();
                Document terminalPublication = intent == null ? null : intent.get("terminalPublication", Document.class);
                Document deadLetter = intent == null ? null : intent.get("deadLetterPublication", Document.class);
                boolean confirmed = terminalPublication != null && "CONFIRMED".equals(terminalPublication.getString("state"))
                        && terminal.getString("reason") != null
                        && terminal.getString("reason").equals(terminalPublication.getString("reason"))
                        && deadLetter != null && "CONFIRMED".equals(deadLetter.getString("state"))
                        && terminal.getString("reason").equals(deadLetter.getString("reason"))
                        && deadLetter.get("source", Document.class) != null
                        && stream.equals(deadLetter.get("source", Document.class).getString("stream"))
                        && group.equals(deadLetter.get("source", Document.class).getString("group"))
                        && messageId.equals(deadLetter.get("source", Document.class).getString("messageId"));
                session.commitTransaction();
                return confirmed;
            } catch (RuntimeException error) {
                try { session.abortTransaction(); } catch (RuntimeException abortError) { error.addSuppressed(abortError); }
                throw error;
            }
        }
    }

    /**
     * Ghi observation ledger đã trích xuất, không tạo quyết định terminal hoặc ACK.
     * @param stream source stream
     * @param group consumer group
     * @param messageId message identity
     * @param tenant tenant khai báo
     * @param document document khai báo
     * @param version phiên bản khai báo
     * @param job logical job
     */
    public void observeTerminalRedelivery(String stream, String group, String messageId, String tenant,
            String document, int version, String job) {
        Document id = new Document("stream", stream).append("group", group).append("messageId", messageId);
        Document filter = new Document("_id", id).append("tenantId", tenant).append("documentId", document)
                .append("documentVersion", version).append("jobId", job).append("decision", "OBSERVED");
        filter.append("classification", "DOCUMENT_PRESENT");
        Document observation = new Document("classification", "TERMINAL_REDELIVERY").append("verification", "VERIFIED");
        Document update = new Document("$addToSet", new Document("classifications", observation))
                .append("$set", observation).append("$currentDate", new Document("classificationObservedAt", true));
        mongo.getCollection(COLLECTION).withWriteConcern(WriteConcern.MAJORITY).updateOne(filter, update);
    }

    /**
     * Ghi nhận message sai định dạng với metadata nguồn tối thiểu, không lưu payload.
     * @param stream source stream
     * @param group consumer group
     * @param messageId message identity
     */
    public void observeMalformed(String stream, String group, String messageId) {
        if (stream == null || stream.isBlank() || group == null || group.isBlank()
                || messageId == null || messageId.isBlank()) throw new IllegalArgumentException("Invalid source identity");
        Document id = new Document("stream", stream).append("group", group).append("messageId", messageId);
        Document observation = new Document("_id", id).append("namespace", NAMESPACE).append("decision", "OBSERVED")
                .append("classification", "MALFORMED").append("verification", "UNVERIFIED").append("observedAt", new Date());
        try {
            mongo.getCollection(COLLECTION).withWriteConcern(WriteConcern.MAJORITY).insertOne(observation);
        } catch (MongoWriteException error) {
            if (error.getError().getCode() != 11000 || mongo.getCollection(COLLECTION).withReadConcern(ReadConcern.MAJORITY)
                    .find(new Document("_id", id).append("classification", "MALFORMED")).first() == null) throw error;
        }
    }

    /**
     * Ghi observation cho namespace cụ thể, giữ nguyên identity cũ của document-service.
     * @param namespace namespace source
     * @param stream source stream
     * @param group consumer group
     * @param messageId source message
     * @param tenant tenant được khai báo
     * @param document document được khai báo
     * @param version phiên bản được khai báo
     * @param job logical job được khai báo
     */
    public void observeInNamespace(String namespace, String stream, String group, String messageId,
            String tenant, String document, int version, String job) {
        if (namespace == null || namespace.isBlank() || stream == null || stream.isBlank()
                || group == null || group.isBlank() || messageId == null || messageId.isBlank()
                || tenant == null || tenant.isBlank() || document == null || document.isBlank()
                || version <= 0 || job == null || job.isBlank()) throw new IllegalArgumentException("Invalid audit identity");
        Document id = new Document("stream", stream).append("group", group).append("messageId", messageId);
        if (!NAMESPACE.equals(namespace)) id.append("namespace", namespace);
        Document identity = new Document("_id", id).append("tenantId", tenant).append("documentId", document)
                .append("documentVersion", version).append("jobId", job);
        Document observation = new Document(identity).append("namespace", namespace).append("decision", "OBSERVED")
                .append("verification", "UNVERIFIED").append("observedAt", new Date());
        try {
            mongo.getCollection(COLLECTION).withWriteConcern(WriteConcern.MAJORITY).insertOne(observation);
        } catch (MongoWriteException error) {
            if (error.getError().getCode() != 11000 || mongo.getCollection(COLLECTION)
                    .withReadConcern(ReadConcern.MAJORITY).find(identity).first() == null) throw error;
        }
    }
}
