package com.linh.document.controller;

import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.linh.document.dto.response.ApiResponse;
import com.linh.document.exception.DocumentException;
import com.linh.document.services.extraction.impl.CurrentSourceVerifier;
import com.linh.document.services.extraction.impl.CurrentSourceVerifier.Request;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HashSet;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

/** Chat-only internal endpoint. Cookie-free actor proof is independent of service authentication. */
@RestController
@ConditionalOnProperty(name = {"document.embedding.enabled", "document.delegation.enabled"})
public final class SourceVerificationController {
    public static final String PATH = "/internal/v1/documents/verify-sources";
    private static final int MAX_BODY = 32 * 1024;
    private static final ObjectMapper JSON = new ObjectMapper().enable(JsonParser.Feature.STRICT_DUPLICATE_DETECTION)
            .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
            .enable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES);
    private final CurrentSourceVerifier verifier;
    private final String token;

    public SourceVerificationController(CurrentSourceVerifier verifier,
            @Value("${CHAT_TO_DOCUMENT_SERVICE_TOKEN:}") String token) {
        this.verifier = verifier;
        this.token = token;
    }

    @PostMapping(value = PATH, consumes = "application/json")
    public ResponseEntity<?> verify(@RequestHeader HttpHeaders headers, HttpServletRequest http) {
        var auth = headers.get(HttpHeaders.AUTHORIZATION);
        if (token == null || token.length() < 32 || auth == null || auth.size() != 1
                || !MessageDigest.isEqual(("Bearer " + token).getBytes(StandardCharsets.UTF_8),
                        auth.getFirst().getBytes(StandardCharsets.UTF_8))) return failure(401, "SERVICE_CREDENTIAL_INVALID");
        var proofs = headers.get("X-Actor-Delegation");
        if (proofs == null || proofs.size() != 1 || !proofs.getFirst().matches("ad1_[A-Za-z0-9_-]{43}"))
            return failure(403, "SOURCE_ACCESS_DENIED");
        Request request;
        try {
            if (http.getContentLengthLong() > MAX_BODY) return failure(400, "VALIDATION_FAILED");
            byte[] body = http.getInputStream().readNBytes(MAX_BODY + 1);
            if (body.length > MAX_BODY) return failure(400, "VALIDATION_FAILED");
            var node = JSON.readTree(body);
            if (!valid(node)) return failure(400, "VALIDATION_FAILED");
            request = JSON.treeToValue(node, Request.class);
        } catch (IOException | IllegalArgumentException malformed) {
            return failure(400, "VALIDATION_FAILED");
        }
        try {
            return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                    .body(ApiResponse.success(verifier.verify(request, proofs.getFirst())));
        } catch (DocumentException denied) {
            return denied.status().is4xxClientError() ? failure(403, "SOURCE_ACCESS_DENIED")
                    : failure(503, "FINAL_AUTHORITY_UNAVAILABLE");
        } catch (RuntimeException unavailable) {
            return failure(503, "FINAL_AUTHORITY_UNAVAILABLE");
        }
    }

    private static boolean valid(JsonNode node) {
        if (node == null || !node.isObject() || !text(node, "requestId", 128)
                || !id(node, "tenantId") || !id(node, "courseId") || !id(node, "actorUserId")
                || !"chat:ask".equals(node.path("action").asText()) || !node.path("sources").isArray()
                || node.path("sources").size() < 1 || node.path("sources").size() > 8) return false;
        var ids = new HashSet<String>();
        for (var source : node.path("sources")) {
            if (!source.isObject() || !text(source, "documentId", 128) || !text(source, "chunkId", 256)
                    || !text(source, "indexVersion", 256) || !integer(source, "documentVersion")
                    || !integer(source, "pageFrom") || !integer(source, "pageTo")
                    || source.path("pageTo").intValue() < source.path("pageFrom").intValue()
                    || !text(source, "textSha256", 64) || !source.path("textSha256").asText().matches("[a-f0-9]{64}")
                    || !text(source, "evidenceId", 68) || !source.path("evidenceId").asText().matches("ev1_[a-f0-9]{64}")
                    || !ids.add(source.path("evidenceId").textValue())) return false;
        }
        return true;
    }

    private static boolean text(JsonNode node, String field, int max) {
        return node.path(field).isTextual() && !node.path(field).textValue().isBlank()
                && node.path(field).textValue().length() <= max;
    }
    private static boolean integer(JsonNode node, String field) {
        return node.path(field).isInt() && node.path(field).intValue() > 0;
    }
    private static boolean id(JsonNode node, String field) {
        return node.path(field).isTextual() && node.path(field).textValue().matches("[a-f0-9]{24}");
    }
    private static ResponseEntity<?> failure(int status, String code) {
        return ResponseEntity.status(status).cacheControl(CacheControl.noStore())
                .body(ApiResponse.failure(new ApiResponse.ApiError(code, "Cannot verify current sources", Map.of())));
    }
}
