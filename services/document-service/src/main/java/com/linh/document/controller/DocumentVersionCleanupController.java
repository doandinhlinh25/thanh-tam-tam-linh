package com.linh.document.controller;

import static com.linh.document.services.business.DocumentOperationsService.error;
import com.fasterxml.jackson.databind.JsonNode;
import com.linh.document.services.business.DocumentVersionCleanup;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;

/** Internal vector-owner attestation; credential and live lease are both required. */
@RestController
public class DocumentVersionCleanupController {
    private final DocumentVersionCleanup cleanup;
    private final String token;
    public DocumentVersionCleanupController(DocumentVersionCleanup cleanup, @Value("${document.versions.cleanup-token:}") String token) { this.cleanup = cleanup; this.token = token; }
    private void verify(String value) {
        if (token.length() < 32 || !MessageDigest.isEqual(("Bearer " + token).getBytes(StandardCharsets.UTF_8), Objects.toString(value, "").getBytes(StandardCharsets.UTF_8)))
            throw error(HttpStatus.UNAUTHORIZED, "SERVICE_CREDENTIAL_INVALID", "Cleanup worker chưa xác thực");
    }
    @PostMapping("/internal/document-versions/cleanup/claim")
    public ResponseEntity<?> claim(@RequestHeader(value = "Authorization", required = false) String credential, @RequestBody JsonNode body) {
        verify(credential);
        if (!body.isObject() || !body.isEmpty()) throw error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Body phải rỗng");
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(Map.of("code", "success", "data", cleanup.claimVectors()));
    }
    @PostMapping("/internal/document-versions/cleanup/{jobId}/complete")
    public ResponseEntity<?> complete(@PathVariable String jobId, @RequestHeader(value = "Authorization", required = false) String credential,
            @RequestHeader(value = "X-Cleanup-Lease", required = false) String lease, @RequestBody JsonNode body) {
        verify(credential);
        if (!body.isObject() || body.size() != 1 || !body.path("vectorsDeleted").isBoolean() || !body.path("vectorsDeleted").asBoolean())
            throw error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Worker phải xác nhận đã xóa vector đúng phiên bản");
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(Map.of("code", "success", "data", cleanup.completeVectors(jobId, lease)));
    }
}
