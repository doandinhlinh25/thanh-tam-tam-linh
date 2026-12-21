package com.linh.document.controller;

import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.linh.document.dto.response.ApiResponse;
import com.linh.document.exception.DocumentException;
import com.linh.document.services.extraction.impl.CourseVectorSearch;
import com.linh.document.services.extraction.impl.CourseVectorSearch.Request;
import java.io.IOException;
import jakarta.servlet.http.HttpServletRequest;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

/** Internal L01 API. Service authentication is independent of delegated actor verification. */
@RestController
@ConditionalOnProperty(name = {"document.embedding.enabled", "document.delegation.enabled"})
public final class VectorSearchController {
    private static final ObjectMapper JSON = new ObjectMapper().enable(JsonParser.Feature.STRICT_DUPLICATE_DETECTION)
            .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS);
    private final CourseVectorSearch search;
    private final String token;

    public VectorSearchController(CourseVectorSearch search,
            @Value("${RETRIEVAL_TO_DOCUMENT_TOKEN:}") String token) {
        this.search = search;
        this.token = token;
    }

    private static final int MIN_TOKEN_LENGTH = 32;
    private static final String INDEX_STATUS = "/internal/v1/documents/index-status";

    private boolean validService(HttpHeaders headers) {
        String auth = headers.getFirst(HttpHeaders.AUTHORIZATION);
        return !token.isBlank() && token.length() >= MIN_TOKEN_LENGTH && auth != null
                && headers.get(HttpHeaders.AUTHORIZATION).size() == 1
                && MessageDigest.isEqual(("Bearer " + token).getBytes(StandardCharsets.UTF_8),
                        auth.getBytes(StandardCharsets.UTF_8));
    }

    /** Return only aggregate readiness to the authenticated Retrieval service. */
    @GetMapping(INDEX_STATUS)
    public ResponseEntity<?> indexStatus(@RequestHeader HttpHeaders headers) {
        if (!validService(headers)) return failure(401, "SERVICE_CREDENTIAL_INVALID");
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(search.indexStatus());
    }

    @PostMapping(value = "/internal/v1/documents/vector-search", consumes = "application/json")
    public ResponseEntity<?> search(@RequestHeader HttpHeaders headers, HttpServletRequest http) {
        if (!validService(headers)) return failure(401, "SERVICE_CREDENTIAL_INVALID");
        String proof = headers.getFirst("X-Actor-Delegation");
        if (proof == null || !proof.matches("ad1_[A-Za-z0-9_-]{43}") || headers.get("X-Actor-Delegation").size() != 1)
            return failure(403, "ACCESS_DENIED");
        Request request;
        try {
            int limit = 64 * 1024;
            if (http.getContentLengthLong() > limit) return failure(400, "VALIDATION_FAILED");
            byte[] body = http.getInputStream().readNBytes(limit + 1);
            if (body.length > limit) return failure(400, "VALIDATION_FAILED");
            var node = JSON.readTree(body);
            if (!node.isObject() || !node.path("candidateK").isInt() || node.has("expectedIndexVersion")
                    && !node.path("expectedIndexVersion").isTextual()) return failure(400, "VALIDATION_FAILED");
            for (var field : node.properties()) {
                if (!"candidateK".equals(field.getKey()) && (!field.getValue().isTextual()
                        || field.getValue().textValue().isBlank())) return failure(400, "VALIDATION_FAILED");
            }
            request = JSON.treeToValue(node, Request.class);
            if (request.requestId() == null || request.tenantId() == null || request.courseId() == null
                    || request.actorUserId() == null || request.query() == null || !"course_only".equals(request.scope())
                    || !"chat:ask".equals(request.action()) || request.candidateK() < 1 || request.candidateK() > 100)
                return failure(400, "VALIDATION_FAILED");
        } catch (IOException malformed) {
            return failure(400, "VALIDATION_FAILED");
        }
        try {
            return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(ApiResponse.success(search.search(request, proof)));
        } catch (DocumentException failure) {
            if (failure.status().value() == 409) return failure(409, "INDEX_VERSION_MISMATCH");
            if (failure.status().is4xxClientError()) return failure(403, "ACCESS_DENIED");
            return failure(503, "RETRIEVAL_UNAVAILABLE");
        } catch (RuntimeException unavailable) {
            return failure(503, "RETRIEVAL_UNAVAILABLE");
        }
    }

    private ResponseEntity<?> failure(int status, String code) {
        return ResponseEntity.status(status).cacheControl(CacheControl.noStore())
                .body(ApiResponse.failure(new ApiResponse.ApiError(code, "Document search failed", Map.of())));
    }
}
