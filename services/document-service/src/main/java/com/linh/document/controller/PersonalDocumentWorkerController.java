package com.linh.document.controller;

import static com.linh.document.services.business.DocumentOperationsService.error;
import com.fasterxml.jackson.databind.JsonNode;
import com.linh.document.services.authorization.PersonalDocumentAuthorizationGateway.Actor;
import com.linh.document.services.business.PersonalDocumentLifecycle;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;

@RestController
@ConditionalOnProperty(name = "document.personal.enabled", havingValue = "true")
public class PersonalDocumentWorkerController {
    private final PersonalDocumentLifecycle lifecycle;
    private final String token;
    public PersonalDocumentWorkerController(PersonalDocumentLifecycle lifecycle, @Value("${document.personal.worker-token:}") String token) {
        this.lifecycle = lifecycle; this.token = token;
    }
    private Actor verify(String credential, JsonNode body, Set<String> fields) {
        if (token.length() < 32 || !MessageDigest.isEqual(("Bearer " + token).getBytes(StandardCharsets.UTF_8), Objects.toString(credential, "").getBytes(StandardCharsets.UTF_8)))
            throw error(HttpStatus.UNAUTHORIZED, "SERVICE_CREDENTIAL_INVALID", "Private worker chưa xác thực");
        if (!body.isObject()) throw error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Cần JSON object");
        body.fieldNames().forEachRemaining(key -> { if (!fields.contains(key)) throw error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Trường không hợp lệ"); });
        for (String key : List.of("tenantId", "ownerUserId")) if (!body.path(key).asText().matches("[a-f0-9]{24}"))
            throw error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Scope worker không hợp lệ");
        if (!body.path("attemptId").asText().matches("[a-f0-9-]{36}")) throw error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Cần attemptId");
        return new Actor(body.path("tenantId").asText(), body.path("ownerUserId").asText());
    }
    @PostMapping("/internal/personal-documents/{id}/claim")
    public ResponseEntity<?> claim(@PathVariable String id, @RequestHeader(value = "Authorization", required = false) String credential, @RequestBody JsonNode body) {
        var actor = verify(credential, body, Set.of("tenantId", "ownerUserId", "attemptId"));
        return response(lifecycle.claim(actor, id, body.path("attemptId").asText()));
    }
    @PostMapping("/internal/personal-documents/{id}/events")
    public ResponseEntity<?> event(@PathVariable String id, @RequestHeader(value = "Authorization", required = false) String credential,
            @RequestHeader(value = "X-Worker-Lease", required = false) String lease, @RequestBody JsonNode body) {
        var actor = verify(credential, body, Set.of("tenantId", "ownerUserId", "attemptId", "type", "stage", "pageCount", "chunkCount", "failureCode", "artifactsCommitted", "generation"));
        for (String key : List.of("pageCount", "chunkCount")) if (body.hasNonNull(key) && (!body.path(key).isIntegralNumber() || !body.path(key).canConvertToInt()))
            throw error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Counts phải là số nguyên");
        if (body.hasNonNull("artifactsCommitted") && !body.path("artifactsCommitted").isBoolean()) throw error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Cần boolean");
        if (body.hasNonNull("stage") && !body.path("stage").isTextual()) throw error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Cần stage text");
        return response(lifecycle.event(actor, id, body.path("attemptId").asText(), lease, body.path("type").asText(), body.path("stage").asText(null),
                body.hasNonNull("pageCount") ? body.path("pageCount").asInt() : null, body.hasNonNull("chunkCount") ? body.path("chunkCount").asInt() : null,
                body.path("failureCode").asText(null), body.path("artifactsCommitted").asBoolean(), body.path("generation").asText(null)));
    }
    private ResponseEntity<?> response(Object data) { return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(Map.of("code", "success", "data", data)); }
}
