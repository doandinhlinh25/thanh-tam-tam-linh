package com.linh.document.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.linh.document.dto.response.ApiResponse;
import com.linh.document.services.authorization.ReportingAuthorizationGateway;
import com.linh.document.services.business.DocumentOperationsService;
import jakarta.servlet.http.HttpServletRequest;
import java.time.Instant;
import java.security.MessageDigest;
import java.nio.charset.StandardCharsets;
import java.util.*;
import org.bson.Document;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.aggregation.Aggregation;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;

/** Public reads/retry share current Tenant authorization; internal summary never accepts a service key alone. */
@RestController
public class DocumentOperationsController {
    private final DocumentOperationsService operations;
    private final ReportingAuthorizationGateway authorization;
    private final MongoTemplate mongo;
    private final String reportingToken;

    public DocumentOperationsController(DocumentOperationsService operations, ReportingAuthorizationGateway authorization,
            MongoTemplate mongo, @Value("${document.reporting.token:}") String reportingToken) {
        this.operations = operations; this.authorization = authorization; this.mongo = mongo; this.reportingToken = reportingToken;
    }

    @GetMapping("/api/v1/courses/{courseId}/documents")
    public ResponseEntity<?> list(@PathVariable String courseId, HttpServletRequest request,
            @RequestParam(defaultValue = "") String q, @RequestParam(required = false) String status,
            @RequestParam(defaultValue = "1") int page, @RequestParam(defaultValue = "20") int pageSize) {
        operations.requireEnabled();
        String tenant = request.getHeader("x-tenant-id");
        JsonNode scope = authorization.authorize(request, tenant, courseId, false);
        var data = operations.list(tenant, List.of(courseId), q, status, page, pageSize, null, null);
        unchanged(request, scope, tenant, courseId);
        return publicResponse(HttpStatus.OK, data);
    }

    @GetMapping("/api/v1/tenants/{tenantId}/documents")
    public ResponseEntity<?> tenantList(@PathVariable String tenantId, HttpServletRequest request,
            @RequestParam(required = false) String courseId,
            @RequestParam(defaultValue = "") String q, @RequestParam(required = false) String status,
            @RequestParam(defaultValue = "1") int page, @RequestParam(defaultValue = "20") int pageSize) {
        operations.requireEnabled();
        if (!tenantId.equals(request.getHeader("x-tenant-id")))
            throw DocumentOperationsService.error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Selected tenant không khớp đường dẫn");
        var scope = authorization.authorize(request, tenantId, courseId, false);
        List<String> courses = new ArrayList<>();
        scope.path("courses").forEach(item -> courses.add(item.path("id").asText()));
        var data = operations.list(tenantId, courses, q, status, page, pageSize, null, null);
        unchanged(request, scope, tenantId, courseId);
        return publicResponse(HttpStatus.OK, data);
    }

    @GetMapping("/api/v1/courses/{courseId}/documents/{documentId}")
    public ResponseEntity<?> detail(@PathVariable String courseId, @PathVariable String documentId, HttpServletRequest request) {
        return read(courseId, documentId, request, false);
    }

    @GetMapping("/api/v1/courses/{courseId}/documents/{documentId}/processing")
    public ResponseEntity<?> processing(@PathVariable String courseId, @PathVariable String documentId, HttpServletRequest request) {
        return read(courseId, documentId, request, true);
    }

    private ResponseEntity<?> read(String courseId, String id, HttpServletRequest request, boolean processing) {
        operations.requireEnabled();
        String tenant = request.getHeader("x-tenant-id");
        var scope = authorization.authorize(request, tenant, courseId, false);
        var row = operations.document(tenant, courseId, id);
        Object data = processing ? operations.processing(row) : DocumentOperationsService.publicDocument(row);
        unchanged(request, scope, tenant, courseId);
        return publicResponse(HttpStatus.OK, data);
    }

    @PostMapping("/api/v1/courses/{courseId}/documents/{documentId}/reprocess")
    public ResponseEntity<?> reprocess(@PathVariable String courseId, @PathVariable String documentId, HttpServletRequest request,
            @RequestHeader(value = "Idempotency-Key", required = false) String key,
            @RequestBody(required = false) Map<String, Object> body) {
        operations.requireEnabled();
        if (body != null && !body.isEmpty()) throw DocumentOperationsService.error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Body phải rỗng");
        String tenant = request.getHeader("x-tenant-id");
        var scope = authorization.authorize(request, tenant, courseId, true);
        var data = operations.reprocess(operations.document(tenant, courseId, documentId), scope.path("actorId").asText(), key);
        return publicResponse(HttpStatus.ACCEPTED, data);
    }

    @PostMapping("/internal/reporting/summary")
    public ResponseEntity<?> summary(HttpServletRequest request, @RequestBody JsonNode body) {
        operations.requireEnabled();
        if (reportingToken.length() < 32 || !MessageDigest.isEqual(("Bearer " + reportingToken).getBytes(StandardCharsets.UTF_8),
                Objects.toString(request.getHeader("Authorization"), "").getBytes(StandardCharsets.UTF_8)))
            throw DocumentOperationsService.error(HttpStatus.UNAUTHORIZED, "SERVICE_CREDENTIAL_INVALID", "Service chưa xác thực");
        if (!Objects.toString(request.getHeader("x-actor-delegation"), "").matches("ad1_[A-Za-z0-9_-]{43}"))
            throw DocumentOperationsService.error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Cần management actor");
        body.fieldNames().forEachRemaining(key -> {
            if (!Set.of("tenantId", "courseId", "from", "to", "recentLimit").contains(key))
                throw DocumentOperationsService.error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Trường không hợp lệ");
        });
        String tenant = body.path("tenantId").asText(), course = body.path("courseId").isTextual() ? body.path("courseId").asText() : null;
        var scope = authorization.authorize(request, tenant, course, false);
        List<String> courses = new ArrayList<>();
        scope.path("courses").forEach(item -> courses.add(item.path("id").asText()));
        int limit = body.path("recentLimit").asInt(5);
        if (limit < 1 || limit > 10) throw DocumentOperationsService.error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Limit không hợp lệ");
        var filter = new Document("tenantId", tenant).append("courseId", new Document("$in", courses));
        Instant from = parseDate(body, "from"), to = parseDate(body, "to");
        if (from != null && to != null && !from.isBefore(to)) throw DocumentOperationsService.error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Khoảng thời gian không hợp lệ");
        if (from != null || to != null) {
            var time = new Document(); if (from != null) time.put("$gte", Date.from(from)); if (to != null) time.put("$lt", Date.from(to)); filter.put("createdAt", time);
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
                String status = DocumentOperationsService.uiStatus(count.getString("_id"));
                counts.put(status, counts.get(status) + ((Number) count.get("count")).longValue());
            }
            for (Document row : result.getList("recentDocuments", Document.class)) recent.add(DocumentOperationsService.publicDocument(row));
        }
        unchanged(request, scope, tenant, course);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(Map.of("code", "success", "data", Map.of(
                "total", counts.values().stream().mapToLong(Long::longValue).sum(), "byStatus", counts,
                "recentDocuments", recent, "scopeFingerprint", scope.path("scopeFingerprint").asText(), "asOf", Instant.now().toString())));
    }

    private void unchanged(HttpServletRequest request, JsonNode scope, String tenant, String course) {
        var latest = authorization.authorize(request, tenant, course, false);
        if (!latest.path("scopeFingerprint").asText().equals(scope.path("scopeFingerprint").asText()))
            throw DocumentOperationsService.error(HttpStatus.FORBIDDEN, "ACCESS_DENIED", "Quyền đã thay đổi");
    }
    private static Instant parseDate(JsonNode body, String key) {
        if (!body.hasNonNull(key)) return null;
        try { return Instant.parse(body.path(key).asText()); }
        catch (RuntimeException error) { throw DocumentOperationsService.error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Ngày không hợp lệ"); }
    }
    private ResponseEntity<?> publicResponse(HttpStatus status, Object value) {
        return ResponseEntity.status(status).cacheControl(CacheControl.noStore()).body(ApiResponse.success(value));
    }
}
