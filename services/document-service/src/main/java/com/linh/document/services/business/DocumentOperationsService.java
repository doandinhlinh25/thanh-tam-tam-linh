package com.linh.document.services.business;

import com.linh.document.exception.DocumentException;
import com.linh.document.constants.DocumentContract;
import com.linh.document.utils.IngestionJobIds;
import com.linh.document.services.storage.IDocumentObjectStore;
import java.time.Instant;
import java.util.*;
import java.util.regex.Pattern;
import org.bson.Document;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.aggregation.Aggregation;
import org.springframework.data.mongodb.core.query.*;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

/** Document-owned metadata, durable retry acceptance and per-attempt worker fencing. */
@Service
public class DocumentOperationsService {
    private static final int MAX_EXTRACTION_ATTEMPTS = 5;
    private final MongoTemplate mongo;
    private final TransactionTemplate transactions;
    private final IDocumentObjectStore objects;
    /** Extraction is committed; only embedding and index publication failed. Reported as INGESTION_FAILED. */
    public static final String INDEXING_FAILED = "INDEXING_FAILED";
    private final boolean enabled;
    private final boolean retryEnabled;

    public DocumentOperationsService(MongoTemplate mongo, TransactionTemplate transactions, IDocumentObjectStore objects,
            @Value("${document.operations.enabled:false}") boolean enabled,
            @Value("${document.operations.reprocess-enabled:false}") boolean retryEnabled,
            @Value("${document.operations.worker-v2-ready:false}") boolean workerReady) {
        this.mongo = mongo; this.transactions = transactions; this.objects = objects;
        this.enabled = enabled; this.retryEnabled = retryEnabled && workerReady;
    }

    public void requireEnabled() {
        if (!enabled) throw error(HttpStatus.FORBIDDEN, "FEATURE_DISABLED", "Chức năng tài liệu đang đóng");
    }

    @jakarta.annotation.PostConstruct
    public void indexReadiness() {
        if (enabled && retryEnabled && mongo.indexOps("ingestion_attempts").getIndexInfo().stream()
                .noneMatch(index -> "ops_retry_idempotency".equals(index.getName()) && index.isUnique()))
            throw new IllegalStateException("Apply operations Mongo migration before enabling document reprocess");
    }

    public static String uiStatus(String raw) {
        if (raw == null) return "pending";
        return switch (raw) {
            case "PROCESSING" -> "processing";
            case "COMPLETED" -> "completed";
            case "FAILED" -> "failed";
            default -> "pending";
        };
    }

    /**
     * Dashboard document summary over trusted course scope. Tombstoned documents
     * ({@code deletedAt} set, i.e. DELETING or DELETED) are excluded from counts and recent rows.
     */
    public Map<String, Object> reportingSummary(String tenantId, List<String> courses, Instant from, Instant to, int limit) {
        var filter = new Document("tenantId", tenantId).append("courseId", new Document("$in", courses)).append("deletedAt", null);
        if (from != null || to != null) {
            var time = new Document();
            if (from != null) time.put("$gte", Date.from(from));
            if (to != null) time.put("$lt", Date.from(to));
            filter.put("createdAt", time);
        }
        var facet = new Document("recentDocuments", List.of(new Document("$sort", new Document("createdAt", -1).append("_id", -1)), new Document("$limit", limit)))
                .append("counts", List.of(new Document("$group", new Document("_id", "$status").append("count", new Document("$sum", 1)))));
        var aggregation = Aggregation.newAggregation(context -> new Document("$match", filter), context -> new Document("$facet", facet));
        var result = mongo.aggregate(aggregation, "documents", Document.class).getUniqueMappedResult();
        var counts = new LinkedHashMap<String, Long>();
        for (String status : List.of("pending", "processing", "completed", "failed")) counts.put(status, 0L);
        List<Map<String, Object>> recent = new ArrayList<>();
        if (result != null) {
            for (Document count : result.getList("counts", Document.class)) {
                String status = uiStatus(count.getString("_id"));
                counts.put(status, counts.get(status) + ((Number) count.get("count")).longValue());
            }
            for (Document row : result.getList("recentDocuments", Document.class)) recent.add(publicDocument(row));
        }
        var summary = new LinkedHashMap<String, Object>();
        summary.put("total", counts.values().stream().mapToLong(Long::longValue).sum());
        summary.put("byStatus", counts);
        summary.put("recentDocuments", recent);
        return summary;
    }

    public static Map<String, Object> publicDocument(Document value) {
        var result = new LinkedHashMap<String, Object>();
        result.put("id", value.getString("_id"));
        for (String field : List.of("tenantId", "courseId", "fileName", "byteSize", "documentVersion", "pageCount", "chunkCount")) result.put(field, value.get(field));
        result.put("rawStatus", value.getString("status"));
        result.put("uiStatus", uiStatus(value.getString("status")));
        for (String field : List.of("createdAt", "updatedAt", "finishedAt")) result.put(field, instant(value.get(field)));
        result.put("error", "FAILED".equals(value.getString("status")) ? failureView(value.getString("failureCode")) : null);
        String excerpt = "COMPLETED".equals(value.getString("status")) &&
                value.get("currentAttemptId") instanceof String &&
                Objects.equals(value.get("activeGeneration"), value.get("currentAttemptId")) && value.get("artifactExcerpt") instanceof String text
                ? text.substring(0, Math.min(4000, text.length())) : null;
        result.put("extractedText", excerpt); result.put("excerptAvailable", excerpt != null);
        return result;
    }

    /** Maximum excerpt length, matching {@code extractedText.maxLength} in the operations contract. */
    static final int EXCERPT_LIMIT = 4000;
    private static final int EXCERPT_MAX_PAGES = 50;

    /**
     * Document detail view. When no worker excerpt was recorded, the excerpt is read from the
     * committed extracted pages of the active generation (same document version and extraction
     * operation), so automatically indexed documents show their opening text.
     */
    public Map<String, Object> detail(Document row) {
        var result = publicDocument(row);
        if (!Boolean.TRUE.equals(result.get("excerptAvailable"))) {
            String excerpt = committedExcerpt(row);
            if (excerpt != null) {
                result.put("extractedText", excerpt);
                result.put("excerptAvailable", true);
            }
        }
        return result;
    }

    String committedExcerpt(Document row) {
        if (!"COMPLETED".equals(row.getString("status")) || row.get("deletedAt") != null
                || !(row.get("activeGeneration") instanceof String generation) || generation.isBlank()
                || !(row.get("documentVersion") instanceof Number version) || !(row.get("_id") instanceof String id))
            return null;
        var query = Query.query(Criteria.where("tenantId").is(row.getString("tenantId")).and("documentId").is(id)
                .and("documentVersion").is(version.intValue()).and("extractionOperationId").is(generation))
                .with(org.springframework.data.domain.Sort.by("pageNumber")).limit(EXCERPT_MAX_PAGES).cursorBatchSize(4);
        query.fields().include("extractedText");
        var text = new StringBuilder();
        for (Document page : mongo.find(query, Document.class, "extracted_pages")) {
            if (!(page.get("extractedText") instanceof String value) || value.isBlank()) continue;
            if (!text.isEmpty()) text.append("\n\n");
            text.append(value.strip());
            if (text.length() >= EXCERPT_LIMIT) break;
        }
        if (text.isEmpty()) return null;
        int end = Math.min(EXCERPT_LIMIT, text.length());
        if (end < text.length() && Character.isHighSurrogate(text.charAt(end - 1))) end--;
        return text.substring(0, end);
    }

    public Document document(String tenantId, String courseId, String documentId) {
        requireEnabled();
        var row = mongo.findOne(Query.query(Criteria.where("_id").is(documentId).and("tenantId").is(tenantId).and("courseId").is(courseId)
                .and("deletedAt").is(null)), Document.class, "documents");
        if (row == null) throw error(HttpStatus.NOT_FOUND, "RESOURCE_NOT_FOUND", "Không tìm thấy tài liệu");
        return row;
    }

    public Map<String, Object> list(String tenantId, List<String> courses, String q, String status, int page, int size, Instant from, Instant to) {
        requireEnabled();
        if (q.length() > 100 || page < 1 || page > 10000 || size < 1 || size > 100 || (from != null && to != null && !from.isBefore(to)))
            throw error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Query không hợp lệ");
        Criteria criteria = Criteria.where("tenantId").is(tenantId).and("courseId").in(courses).and("deletedAt").is(null);
        if (!q.isBlank()) criteria.and("fileName").regex(Pattern.quote(q.strip()), "i");
        if (status != null) {
            List<String> states = switch (status) {
                case "pending" -> List.of("UPLOADED", "QUEUED", "RETRY_PENDING");
                case "processing" -> List.of("PROCESSING"); case "completed" -> List.of("COMPLETED"); case "failed" -> List.of("FAILED");
                default -> throw error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Status không hợp lệ");
            };
            criteria.and("status").in(states);
        }
        if (from != null || to != null) { var dates = criteria.and("createdAt"); if (from != null) dates.gte(Date.from(from)); if (to != null) dates.lt(Date.from(to)); }
        // One aggregate keeps the filtered count and page in the same read operation.
        var facet = new Document("items", List.of(new Document("$skip", (long) (page - 1) * size), new Document("$limit", size)))
                .append("counts", List.of(new Document("$count", "total")));
        var aggregation = Aggregation.newAggregation(context -> new Document("$match", criteria.getCriteriaObject()),
                context -> new Document("$sort", new Document("createdAt", -1).append("_id", -1)), context -> new Document("$facet", facet));
        var result = mongo.aggregate(aggregation, "documents", Document.class).getUniqueMappedResult();
        List<Document> rows = result == null ? List.of() : result.getList("items", Document.class);
        List<Document> counts = result == null ? List.of() : result.getList("counts", Document.class);
        long total = counts.isEmpty() ? 0 : ((Number) counts.get(0).get("total")).longValue();
        long totalPages = total / size + (total % size == 0 ? 0 : 1);
        return Map.of("items", rows.stream().map(DocumentOperationsService::publicDocument).toList(), "total", total,
                "page", page, "pageSize", size, "totalPages", totalPages, "hasNextPage", page < totalPages,
                "hasPreviousPage", total > 0 && page > 1);
    }

    public Map<String, Object> processing(Document row) {
        requireEnabled();
        var result = new LinkedHashMap<String, Object>();
        result.put("document", publicDocument(row)); result.put("progress", null);
        result.put("pollAfterSeconds", Set.of("COMPLETED", "FAILED").contains(Objects.toString(row.getString("status"), "")) ? 0 : 5);
        String attemptId = row.getString("currentAttemptId");
        var scope = Criteria.where("tenantId").is(row.getString("tenantId")).and("documentId").is(row.getString("_id"))
                .and("documentVersion").is(row.get("documentVersion"));
        var attempt = attemptId == null ? null : mongo.findOne(Query.query(new Criteria().andOperator(scope, Criteria.where("_id").is(attemptId))), Document.class, "ingestion_attempts");
        result.put("attempt", attempt == null ? null : attemptView(attempt));
        var job = mongo.findOne(Query.query(scope), Document.class, "ingestion_jobs");
        var jobView = new LinkedHashMap<String, Object>();
        if (job != null) {
            jobView.put("jobId", job.getString("_id")); jobView.put("status", job.getString("status"));
            for (String field : List.of("createdAt", "updatedAt")) jobView.put(field, instant(job.get(field)));
        }
        result.put("job", job == null ? null : jobView);
        var dispatch = attemptId == null ? null : mongo.findOne(Query.query(new Criteria().andOperator(scope, Criteria.where("_id").is(attemptId))), Document.class, "ingestion_outbox");
        var dispatchView = new LinkedHashMap<String, Object>();
        if (dispatch != null) {
            dispatchView.put("status", dispatch.getString("status")); dispatchView.put("failures", dispatch.getInteger("dispatchFailures", 0));
            dispatchView.put("nextRetryAt", "PENDING".equals(dispatch.getString("status")) ? instant(dispatch.get("nextAt")) : null);
            dispatchView.put("sentAt", instant(dispatch.get("sentAt")));
            dispatchView.put("error", "DISPATCH_DELAYED".equals(dispatch.getString("safeFailureCode")) && !"SENT".equals(dispatch.getString("status"))
                    ? Map.of("reasonCode", "DISPATCH_DELAYED", "message", "BLOCKED".equals(dispatch.getString("status"))
                            ? "Chưa thể gửi yêu cầu xử lý; cần quản trị viên kiểm tra hàng đợi" : "Yêu cầu đã được lưu và đang chờ gửi lại") : null);
        }
        result.put("dispatch", dispatch == null ? null : dispatchView);
        boolean eligible = "FAILED".equals(row.getString("status")) && retryable(row.getString("failureCode"));
        var retry = new LinkedHashMap<String, Object>();
        retry.put("enabled", retryEnabled); retry.put("stateEligible", eligible);
        retry.put("reasonCode", !retryEnabled ? "FEATURE_DISABLED" : !eligible ? "REPROCESS_NOT_ALLOWED" : null);
        result.put("reprocess", retry); // State/config only; POST separately verifies upload permission, CSRF, source and rate.
        return result;
    }

    /**
     * Prepares a retry under the durable authority recorded for its canonical job.
     * @param input tenant-scoped document snapshot
     * @param actorId authorized actor identity
     * @param key idempotency key for the retry request
     * @return stable prepared or legacy attempt view
     */
    public Map<String, Object> reprocess(Document input, String actorId, String key) {
        requireEnabled();
        if (!retryEnabled) throw error(HttpStatus.FORBIDDEN, "FEATURE_DISABLED", "Chưa xác nhận worker hỗ trợ retry v2");
        if (key == null || !key.matches("[A-Za-z0-9._:-]{1,128}")) throw error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Cần Idempotency-Key hợp lệ");
        String documentId = input.getString("_id"), tenantId = input.getString("tenantId");
        Query replay = Query.query(Criteria.where("tenantId").is(tenantId).and("documentId").is(documentId).and("requestedBy").is(actorId).and("idempotencyKey").is(key));
        var existing = mongo.findOne(replay, Document.class, "ingestion_attempts");
        if (existing != null) {
            if (!Objects.equals(existing.get("documentVersion"), input.get("documentVersion")))
                throw error(HttpStatus.CONFLICT, "IDEMPOTENCY_CONFLICT", "Key thuộc phiên bản khác");
            return attemptView(existing);
        }
        if (!"FAILED".equals(input.getString("status")) || !retryable(input.getString("failureCode")))
            throw error(HttpStatus.CONFLICT, "REPROCESS_NOT_ALLOWED", "Chỉ xử lý lại tài liệu lỗi có thể retry");
        if (!objects.exists(input.getString("storageKey"))) throw error(HttpStatus.CONFLICT, "DOCUMENT_SOURCE_MISSING", "Tệp gốc không còn tồn tại");
        return retryTransaction(() -> {
            var duplicate = mongo.findOne(replay, Document.class, "ingestion_attempts");
            if (duplicate != null) {
                if (!Objects.equals(duplicate.get("documentVersion"), input.get("documentVersion")))
                    throw error(HttpStatus.CONFLICT, "IDEMPOTENCY_CONFLICT", "Key thuộc phiên bản khác");
                return attemptView(duplicate);
            }
            var row = document(tenantId, input.getString("courseId"), documentId);
            if (!Objects.equals(row.get("documentVersion"), input.get("documentVersion")))
                throw error(HttpStatus.CONFLICT, "PROCESSING_CONFLICT", "Phiên bản tài liệu đã thay đổi");
            if (!"FAILED".equals(row.getString("status")) || !retryable(row.getString("failureCode")))
                throw error(HttpStatus.CONFLICT, "REPROCESS_NOT_ALLOWED", "Chỉ xử lý lại tài liệu lỗi có thể retry");
            String jobId = IngestionJobIds.forVersion(documentId, row.getInteger("documentVersion"));
            var authority = new com.linh.document.repository.IngestionAuthorityRepository(mongo)
                    .guard(tenantId, documentId, row.getInteger("documentVersion"), jobId);
            if (authority == com.linh.document.repository.IngestionAuthorityRepository.Authority.UNKNOWN) {
                throw error(HttpStatus.CONFLICT, "PROCESSING_CONFLICT", "Authority của job chưa được xác minh");
            }
            if (mongo.count(Query.query(Criteria.where("tenantId").is(tenantId).and("documentId").is(documentId)
                    .and("manual").is(true).and("createdAt").gte(Date.from(Instant.now().minusSeconds(3600)))), "ingestion_attempts") >= 3)
                throw error(HttpStatus.TOO_MANY_REQUESTS, "RETRY_RATE_LIMITED", "Vượt giới hạn xử lý lại trong giờ");
            if (authority == com.linh.document.repository.IngestionAuthorityRepository.Authority.D03
                    && INDEXING_FAILED.equals(row.getString("failureCode"))) return retryIndexing(row, jobId, actorId, key);
            if (authority == com.linh.document.repository.IngestionAuthorityRepository.Authority.D03) {
                var ledgerGuard = Query.query(Criteria.where("_id").is(jobId).and("tenantId").is(tenantId)
                        .and("documentId").is(documentId).and("documentVersion").is(row.get("documentVersion"))
                        .and("registration").is("D03_REGISTERED").and("attemptCount").lt(MAX_EXTRACTION_ATTEMPTS)
                        .and("commitPhase").ne("PREPARED"));
                if (mongo.updateFirst(ledgerGuard, new Update().inc("reprocessGuardRevision", 1),
                        "extraction_message_attempts").getMatchedCount() != 1) {
                    throw error(HttpStatus.CONFLICT, "REPROCESS_NOT_ALLOWED", "Extraction cần đối soát hoặc đã hết lượt");
                }
                if (actorId == null || actorId.isBlank())
                    throw error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Cần actor hợp lệ");
                String identityVersion = Objects.toString(row.get("documentVersion"), "");
                String identity = tenantId.length() + ":" + tenantId + documentId.length() + ":" + documentId
                        + identityVersion.length() + ":" + identityVersion + actorId.length() + ":" + actorId
                        + key.length() + ":" + key;
                String preparedId = UUID.nameUUIDFromBytes(identity.getBytes(java.nio.charset.StandardCharsets.UTF_8)).toString();
                var preparation = new com.linh.document.services.extraction.impl.PreparedAttemptService(mongo, transactions);
                if (!preparation.prepare(tenantId, documentId, row.getInteger("documentVersion"), jobId,
                        preparedId, actorId, key)) {
                    throw error(HttpStatus.CONFLICT, "REPROCESS_NOT_ALLOWED", "Extraction cần đối soát hoặc đã hết lượt");
                }
                Date preparedAt = new Date();
                var documentGuard = Query.query(Criteria.where("_id").is(documentId).and("tenantId").is(tenantId)
                        .and("documentVersion").is(row.get("documentVersion")).and("status").is("FAILED")
                        .and("currentAttemptId").is(row.get("currentAttemptId")));
                var jobGuard = Query.query(Criteria.where("_id").is(jobId).and("tenantId").is(tenantId)
                        .and("documentId").is(documentId).and("documentVersion").is(row.get("documentVersion"))
                        .and("status").is("FAILED"));
                var documentUpdate = new Update().set("status", "RETRY_PENDING").set("currentAttemptId", preparedId)
                        .set("updatedAt", preparedAt).unset("failureCode").unset("finishedAt").unset("pageCount")
                        .unset("chunkCount").unset("artifactExcerpt");
                if (mongo.updateFirst(documentGuard, documentUpdate, "documents").getMatchedCount() != 1
                        || mongo.updateFirst(jobGuard, new Update().set("status", "RETRY_PENDING")
                                .set("currentAttemptId", preparedId).set("updatedAt", preparedAt), "ingestion_jobs")
                                .getMatchedCount() != 1) {
                    throw error(HttpStatus.CONFLICT, "PROCESSING_CONFLICT", "Job đã thay đổi");
                }
                mongo.insert(new Document("tenantId", tenantId).append("documentId", documentId).append("actorId", actorId)
                        .append("action", "document:reprocess").append("attemptId", preparedId).append("createdAt", preparedAt),
                        "document_operation_audit");
                return attemptView(mongo.findById(preparedId, Document.class, "ingestion_attempts"));
            }
            String attemptId = UUID.randomUUID().toString();
            Date now = new Date();
            var accepted = new Document("_id", attemptId).append("tenantId", tenantId).append("documentId", documentId)
                    .append("courseId", row.getString("courseId")).append("documentVersion", row.getInteger("documentVersion"))
                    .append("jobId", jobId).append("requestedBy", actorId).append("idempotencyKey", key).append("manual", true)
                    .append("status", "RETRY_PENDING").append("stage", "dispatch_pending").append("createdAt", now);
            var changed = mongo.updateFirst(Query.query(Criteria.where("_id").is(documentId).and("tenantId").is(tenantId).and("status").is("FAILED")
                    .and("currentAttemptId").is(row.get("currentAttemptId"))), new Update().set("status", "RETRY_PENDING")
                    .set("currentAttemptId", attemptId).set("updatedAt", now).unset("failureCode")
                    .unset("finishedAt").unset("pageCount").unset("chunkCount").unset("artifactExcerpt"), "documents");
            if (changed.getModifiedCount() != 1) throw error(HttpStatus.CONFLICT, "PROCESSING_CONFLICT", "Đã có lượt xử lý khác");
            mongo.insert(accepted, "ingestion_attempts");
            mongo.upsert(Query.query(Criteria.where("_id").is(jobId)), new Update().set("status", "RETRY_PENDING")
                    .set("currentAttemptId", attemptId).set("updatedAt", now).setOnInsert("tenantId", tenantId)
                    .setOnInsert("documentId", documentId).setOnInsert("documentVersion", row.getInteger("documentVersion"))
                    .setOnInsert("createdAt", now), "ingestion_jobs");
            mongo.insert(new Document("_id", attemptId).append("tenantId", tenantId).append("attemptId", attemptId)
                    .append("documentId", documentId).append("documentVersion", row.getInteger("documentVersion"))
                    .append("jobId", jobId).append("status", "PENDING").append("createdAt", now).append("nextAt", now), "ingestion_outbox");
            mongo.insert(new Document("tenantId", tenantId).append("documentId", documentId).append("actorId", actorId)
                    .append("action", "document:reprocess").append("attemptId", attemptId).append("createdAt", now), "document_operation_audit");
            return attemptView(accepted);
        });
    }

    /**
     * Requeues publication of an already committed extraction; must run inside the caller's transaction.
     * Pages are reused. Unpublished vectors of the failed generation are dropped so a changed model output cannot conflict.
     */
    private Map<String, Object> retryIndexing(Document row, String jobId, String actorId, String key) {
        if (actorId == null || actorId.isBlank()) throw error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Cần actor hợp lệ");
        String tenantId = row.getString("tenantId"), documentId = row.getString("_id"), generation = row.getString("failedGeneration");
        Object version = row.get("documentVersion");
        String attemptId = UUID.randomUUID().toString();
        Date now = new Date();
        var ledger = Query.query(Criteria.where("_id").is(jobId).and("tenantId").is(tenantId).and("documentId").is(documentId)
                .and("documentVersion").is(version).and("registration").is("D03_REGISTERED").and("state").is("EXTRACTED")
                .and("commitPhase").is("COMMITTED").and("publishState").is("DEAD_LETTER").and("attemptToken").is(generation));
        if (generation == null || mongo.updateFirst(ledger, new Update().set("publishState", "PENDING").set("publishCount", 0)
                .set("publishAfter", now).set("publishAttemptId", attemptId).unset("publishFailure"),
                "extraction_message_attempts").getMatchedCount() != 1)
            throw error(HttpStatus.CONFLICT, "REPROCESS_NOT_ALLOWED", "Không còn kết quả trích xuất để lập chỉ mục lại");
        var reopened = new Update().set("status", "PROCESSING").set("currentAttemptId", attemptId).set("updatedAt", now)
                .unset("failureCode").unset("failedGeneration").unset("indexStatus").unset("finishedAt");
        if (mongo.updateFirst(Query.query(Criteria.where("_id").is(documentId).and("tenantId").is(tenantId)
                        .and("documentVersion").is(version).and("status").is("FAILED").and("failedGeneration").is(generation)),
                reopened, "documents").getMatchedCount() != 1
                || mongo.updateFirst(Query.query(Criteria.where("_id").is(jobId).and("tenantId").is(tenantId)
                        .and("documentId").is(documentId).and("documentVersion").is(version).and("status").is("FAILED")
                        .and("attemptToken").is(generation)), reopened, "ingestion_jobs").getMatchedCount() != 1)
            throw error(HttpStatus.CONFLICT, "PROCESSING_CONFLICT", "Job đã thay đổi");
        mongo.remove(Query.query(Criteria.where("tenantId").is(tenantId).and("courseId").is(row.getString("courseId"))
                .and("documentId").is(documentId).and("documentVersion").is(version).and("operationId").is(generation)),
                "document_chunk_vectors");
        var attempt = new Document("_id", attemptId).append("tenantId", tenantId).append("documentId", documentId)
                .append("courseId", row.getString("courseId")).append("documentVersion", version).append("jobId", jobId)
                .append("requestedBy", actorId).append("idempotencyKey", key).append("manual", true)
                .append("status", "PROCESSING").append("stage", "indexing").append("createdAt", now).append("startedAt", now);
        mongo.insert(attempt, "ingestion_attempts");
        mongo.insert(new Document("tenantId", tenantId).append("documentId", documentId).append("actorId", actorId)
                .append("action", "document:reprocess").append("attemptId", attemptId).append("createdAt", now),
                "document_operation_audit");
        return attemptView(attempt);
    }

    public <T> T retryTransaction(java.util.function.Supplier<T> work) {
        for (int attempt = 0; attempt < 5; attempt++) {
            try { return transactions.execute(status -> work.get()); }
            catch (DocumentException error) { throw error; }
            catch (RuntimeException error) {
                boolean retry = error instanceof org.springframework.dao.DuplicateKeyException;
                for (Throwable current = error; current != null; current = current.getCause())
                    if (current instanceof com.mongodb.MongoException mongoError &&
                            (mongoError.getCode() == 112 || mongoError.hasErrorLabel("TransientTransactionError"))) retry = true;
                if (!retry || attempt == 4) {
                    var unavailable = DocumentOperationsService.error(HttpStatus.SERVICE_UNAVAILABLE, "DEPENDENCY_UNAVAILABLE", "Chưa thể lưu yêu cầu xử lý lại");
                    unavailable.initCause(error);
                    throw unavailable;
                }
                try { Thread.sleep(10L << attempt); } catch (InterruptedException interrupted) {
                    Thread.currentThread().interrupt(); throw DocumentOperationsService.error(HttpStatus.SERVICE_UNAVAILABLE, "DEPENDENCY_UNAVAILABLE", "Yêu cầu bị gián đoạn");
                }
            }
        }
        throw new IllegalStateException("Unreachable transaction retry");
    }

    public static Map<String, Object> attemptView(Document row) {
        var result = new LinkedHashMap<String, Object>();
        for (String field : List.of("jobId", "status", "stage", "documentVersion")) result.put(field, row.get(field));
        result.put("attemptId", row.getString("_id"));
        for (String field : List.of("createdAt", "queuedAt", "startedAt", "finishedAt", "heartbeatAt")) result.put(field, instant(row.get(field)));
        result.put("leaseExpiresAt", instant(row.get("leaseUntil")));
        result.put("leaseExpired", "PROCESSING".equals(row.getString("status")) && row.get("leaseUntil") instanceof Date until && !until.after(new Date()));
        result.put("error", "FAILED".equals(row.getString("status")) ? failureView(row.getString("failureCode")) : null);
        for (String field : List.of("pageCount", "chunkCount")) result.put(field, "COMPLETED".equals(row.getString("status")) ? row.get(field) : null);
        return result;
    }

    public static Map<String, Object> failureView(String code) {
        String safe = safeFailure(code);
        String message = switch (safe) {
            case "SOURCE_MISSING" -> "Không tìm thấy tệp gốc; cần tải lại tài liệu";
            case "UNSUPPORTED_FORMAT" -> "Định dạng tài liệu không được hỗ trợ";
            case "WORKER_LEASE_EXPIRED" -> "Tiến trình xử lý đã ngừng phản hồi; có thể yêu cầu xử lý lại";
            default -> "Không thể xử lý tài liệu; kiểm tra nguồn hoặc thử lại";
        };
        return Map.of("reasonCode", safe, "message", message, "retryable", retryable(code));
    }

    public static String safeFailure(String code) {
        return Set.of("INGESTION_FAILED", "SOURCE_MISSING", "UNSUPPORTED_FORMAT", "WORKER_LEASE_EXPIRED").contains(code == null ? "" : code) ? code : "INGESTION_FAILED";
    }
    public static boolean retryable(String code) { return Set.of("INGESTION_FAILED", "WORKER_LEASE_EXPIRED", INDEXING_FAILED).contains(code == null ? "" : code); }
    private static Object instant(Object value) { return value instanceof Date date ? date.toInstant().toString() : value instanceof Instant time ? time.toString() : null; }
    public static DocumentException error(HttpStatus status, String code, String message) { return new DocumentException(status, code, message); }
}
