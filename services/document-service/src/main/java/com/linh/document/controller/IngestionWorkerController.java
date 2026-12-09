package com.linh.document.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.linh.document.services.business.DocumentOperationsService;
import com.linh.document.services.business.IngestionLifecycleService;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;

/** Internal-only adapter. A worker credential and current lease are both required for updates. */
@RestController
public class IngestionWorkerController {
    private final IngestionLifecycleService lifecycle;
    private final DocumentOperationsService operations;
    private final String token;
    public IngestionWorkerController(IngestionLifecycleService lifecycle, DocumentOperationsService operations,
            @Value("${document.operations.worker-token:}") String token) {
        this.lifecycle = lifecycle; this.operations = operations; this.token = token;
    }
    private void verify(String supplied) {
        operations.requireEnabled();
        if (token.length() < 32 || !MessageDigest.isEqual(("Bearer " + token).getBytes(StandardCharsets.UTF_8),
                Objects.toString(supplied, "").getBytes(StandardCharsets.UTF_8)))
            throw DocumentOperationsService.error(HttpStatus.UNAUTHORIZED, "SERVICE_CREDENTIAL_INVALID", "Worker chưa xác thực");
    }
    @PostMapping("/internal/ingestion/jobs/{jobId}/claim")
    public ResponseEntity<?> claim(@PathVariable String jobId, @RequestHeader(value = "Authorization", required = false) String authorization,
            @RequestBody JsonNode body) {
        verify(authorization);
        fields(body, Set.of("attemptId"));
        String attempt = body.hasNonNull("attemptId") ? body.path("attemptId").asText() : null;
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(Map.of("code", "success", "data", lifecycle.claim(jobId, attempt)));
    }
    @PostMapping("/internal/ingestion/jobs/{jobId}/attempts/{attemptId}/events")
    public ResponseEntity<?> event(@PathVariable String jobId, @PathVariable String attemptId,
            @RequestHeader(value = "Authorization", required = false) String authorization,
            @RequestHeader(value = "X-Worker-Lease", required = false) String lease, @RequestBody JsonNode body) {
        verify(authorization);
        fields(body, Set.of("type", "pageCount", "chunkCount", "failureCode", "artifactsCommitted", "generation", "excerpt", "stage"));
        if (body.hasNonNull("stage") && !body.path("stage").isTextual())
            throw DocumentOperationsService.error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Stage phải là text");
        for (String key : List.of("pageCount", "chunkCount")) if (body.hasNonNull(key) && (!body.path(key).isIntegralNumber() || !body.path(key).canConvertToInt()))
            throw DocumentOperationsService.error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Counts phải là số nguyên");
        if (body.hasNonNull("artifactsCommitted") && !body.path("artifactsCommitted").isBoolean())
            throw DocumentOperationsService.error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "artifactsCommitted phải là boolean");
        if (body.hasNonNull("excerpt") && !body.path("excerpt").isTextual())
            throw DocumentOperationsService.error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Excerpt phải là text");
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(Map.of("code", "success", "data", lifecycle.event(jobId, attemptId, lease,
                body.path("type").asText(), body.hasNonNull("pageCount") ? body.path("pageCount").asInt() : null,
                body.hasNonNull("chunkCount") ? body.path("chunkCount").asInt() : null, body.path("failureCode").asText(null),
                body.path("artifactsCommitted").asBoolean(), body.path("generation").asText(null), body.path("excerpt").asText(null), body.path("stage").asText(null))));
    }
    private static void fields(JsonNode body, Set<String> allowed) {
        if (!body.isObject()) throw DocumentOperationsService.error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Body không hợp lệ");
        body.fieldNames().forEachRemaining(field -> { if (!allowed.contains(field)) throw DocumentOperationsService.error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Trường không hợp lệ"); });
    }
}
