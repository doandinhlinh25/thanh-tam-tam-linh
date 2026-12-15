package com.linh.document.controller;

import static com.linh.document.services.business.DocumentOperationsService.error;
import com.fasterxml.jackson.databind.JsonNode;
import com.linh.document.dto.response.ApiResponse;
import com.linh.document.services.authorization.DocumentVersionAuthorization;
import com.linh.document.services.authorization.ReportingAuthorizationGateway;
import com.linh.document.services.business.DocumentVersionService;
import jakarta.servlet.http.HttpServletRequest;
import java.util.*;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

/** Course-only version history; no source object keys or extracted content in DTOs. */
@RestController
@RequestMapping("/api/v1/courses/{courseId}/documents/{documentId}/versions")
public class DocumentVersionController {
    private final DocumentVersionService versions;
    private final ReportingAuthorizationGateway authorization;
    public DocumentVersionController(DocumentVersionService versions, ReportingAuthorizationGateway authorization) { this.versions = versions; this.authorization = authorization; }
    private JsonNode scope(HttpServletRequest request) {
        if (!(request.getAttribute(DocumentVersionAuthorization.ATTRIBUTE) instanceof JsonNode scope)) throw error(HttpStatus.UNAUTHORIZED, "SESSION_INVALID", "Thiếu scope đã xác minh");
        return scope;
    }
    private void recheck(HttpServletRequest request, String course) {
        var previous = scope(request);
        var latest = authorization.authorizeAction(request, request.getHeader("x-tenant-id"), course, DocumentVersionAuthorization.action(request));
        if (!previous.path("actorId").asText().equals(latest.path("actorId").asText()) || !previous.path("scopeFingerprint").asText().equals(latest.path("scopeFingerprint").asText())
                || !DocumentVersionAuthorization.action(request).equals(latest.path("action").asText())) throw error(HttpStatus.FORBIDDEN, "ACCESS_DENIED", "Quyền đã thay đổi");
    }
    private ResponseEntity<?> response(HttpStatus status, Object data) { return ResponseEntity.status(status).cacheControl(CacheControl.noStore()).body(ApiResponse.success(data)); }
    private void queries(HttpServletRequest request, Set<String> allowed) {
        request.getParameterMap().forEach((key, values) -> { if (!allowed.contains(key) || values.length != 1) throw error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Query hoặc multipart field không hợp lệ"); });
    }
    @GetMapping
    public ResponseEntity<?> list(@PathVariable String courseId, @PathVariable String documentId, HttpServletRequest request,
            @RequestParam(defaultValue = "1") int page, @RequestParam(defaultValue = "20") int pageSize) {
        scope(request); queries(request, Set.of("page", "pageSize"));
        var data = versions.list(request.getHeader("x-tenant-id"), courseId, documentId, page, pageSize);
        recheck(request, courseId); return response(HttpStatus.OK, data);
    }
    @GetMapping("/{version}")
    public ResponseEntity<?> detail(@PathVariable String courseId, @PathVariable String documentId, @PathVariable int version, HttpServletRequest request) {
        scope(request); queries(request, Set.of());
        var data = versions.detail(request.getHeader("x-tenant-id"), courseId, documentId, version);
        recheck(request, courseId); return response(HttpStatus.OK, data);
    }
    @GetMapping("/operations/{operationId}")
    public ResponseEntity<?> operation(@PathVariable String courseId, @PathVariable String documentId, @PathVariable String operationId, HttpServletRequest request) {
        var actor = scope(request); queries(request, Set.of());
        var data = versions.operation(request.getHeader("x-tenant-id"), courseId, documentId, operationId, actor.path("actorId").asText());
        recheck(request, courseId); return response(HttpStatus.OK, data);
    }
    @PostMapping(consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<?> replace(@PathVariable String courseId, @PathVariable String documentId, HttpServletRequest request,
            @RequestHeader(value = "Idempotency-Key", required = false) String key, @RequestParam int expectedVersion, @RequestParam MultipartFile file) throws java.io.IOException {
        var actor = scope(request); queries(request, Set.of("expectedVersion"));
        if (request.getQueryString() != null || !MediaType.APPLICATION_PDF_VALUE.equals(file.getContentType())
                || !(request instanceof org.springframework.web.multipart.MultipartHttpServletRequest multipart)
                || multipart.getMultiFileMap().size() != 1 || multipart.getFiles("file").size() != 1)
            throw error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Cần duy nhất file PDF và expectedVersion");
        versions.validateSize(file.getSize());
        var data = versions.replace(request.getHeader("x-tenant-id"), courseId, documentId, actor.path("actorId").asText(), key, expectedVersion,
                file.getOriginalFilename(), file.getBytes(), () -> recheck(request, courseId));
        return response(HttpStatus.ACCEPTED, data);
    }
    @PostMapping("/{version}/restore")
    public ResponseEntity<?> restore(@PathVariable String courseId, @PathVariable String documentId, @PathVariable int version, HttpServletRequest request,
            @RequestHeader(value = "Idempotency-Key", required = false) String key, @RequestBody JsonNode body) {
        var actor = scope(request); queries(request, Set.of());
        return response(HttpStatus.ACCEPTED, versions.restore(request.getHeader("x-tenant-id"), courseId, documentId, actor.path("actorId").asText(), key,
                expected(body), version, () -> recheck(request, courseId)));
    }
    @PostMapping("/{version}/purge")
    public ResponseEntity<?> purge(@PathVariable String courseId, @PathVariable String documentId, @PathVariable int version, HttpServletRequest request, @RequestBody JsonNode body) {
        var actor = scope(request); queries(request, Set.of()); recheck(request, courseId);
        return response(HttpStatus.ACCEPTED, versions.purge(request.getHeader("x-tenant-id"), courseId, documentId, version, expected(body), actor.path("actorId").asText()));
    }
    private int expected(JsonNode body) {
        if (!body.isObject() || body.size() != 1 || !body.path("expectedVersion").isIntegralNumber() || !body.path("expectedVersion").canConvertToInt() || body.path("expectedVersion").asInt() < 1)
            throw error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Cần expectedVersion nguyên dương");
        return body.path("expectedVersion").asInt();
    }
    @ExceptionHandler(org.springframework.web.multipart.support.MissingServletRequestPartException.class)
    public ResponseEntity<ApiResponse<Void>> missingPart(org.springframework.web.multipart.support.MissingServletRequestPartException ignored) {
        return ResponseEntity.badRequest().cacheControl(CacheControl.noStore())
                .body(ApiResponse.failure(new ApiResponse.ApiError("VALIDATION_FAILED", "Cần multipart file PDF", Map.of())));
    }
}
