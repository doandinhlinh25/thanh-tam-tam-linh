package com.linh.document.services.authorization;

import com.fasterxml.jackson.databind.JsonNode;
import com.linh.document.exception.DocumentException;
import jakarta.servlet.http.HttpServletRequest;
import java.time.Duration;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

/** Canonical owner comes from Auth through Tenant; never from multipart fields or browser IDs. */
@Component
public class PersonalDocumentAuthorizationGateway {
    public record Actor(String tenantId, String userId) {}
    private final String url, token;
    private final Set<String> origins;
    private final RestClient client;
    public PersonalDocumentAuthorizationGateway(@Value("${document.personal.context-url:}") String url,
            @Value("${document.authorization.token}") String token,
            @Value("${document.operations.allowed-origins:}") String origins) {
        this.url = url; this.token = token;
        this.origins = new HashSet<>(Arrays.stream(origins.split(",")).map(String::strip).filter(s -> !s.isEmpty() && !s.equals("*")).toList());
        var http = java.net.http.HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3))
                .followRedirects(java.net.http.HttpClient.Redirect.NEVER).build();
        var factory = new JdkClientHttpRequestFactory(http); factory.setReadTimeout(Duration.ofSeconds(3));
        client = RestClient.builder().requestFactory(factory).build();
    }
    public void validateConfiguration() {
        try {
            var uri = java.net.URI.create(url);
            if (!Set.of("http", "https").contains(Objects.toString(uri.getScheme(), "")) || uri.getHost() == null
                    || uri.getUserInfo() != null || uri.getQuery() != null || uri.getFragment() != null || token.length() < 32)
                throw new IllegalArgumentException();
        } catch (RuntimeException invalid) { throw new IllegalArgumentException("Invalid private authorization configuration"); }
    }
    public Actor authorize(HttpServletRequest request, String courseId) {
        String tenant = request.getHeader("X-Tenant-Id"), cookie = Objects.toString(request.getHeader("Cookie"), "");
        if (tenant == null || !tenant.matches("[a-f0-9]{24}") || (courseId != null && !courseId.matches("[a-f0-9]{24}")))
            throw error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED");
        if (Arrays.stream(cookie.split(";")).map(String::strip).filter(s -> s.startsWith("tokenAdmin=")).count() != 1)
            throw error(HttpStatus.UNAUTHORIZED, "SESSION_INVALID");
        boolean write = !Set.of("GET", "HEAD").contains(request.getMethod());
        if (write && (!origins.contains(request.getHeader("Origin")) || request.getHeader("X-CSRF-Token") == null))
            throw error(HttpStatus.FORBIDDEN, "CSRF_INVALID");
        if (url.isBlank() || token.length() < 32) throw error(HttpStatus.SERVICE_UNAVAILABLE, "DEPENDENCY_UNAVAILABLE");
        var body = new HashMap<String, Object>(); body.put("tenantId", tenant);
        if (courseId != null) body.put("courseId", courseId);
        try {
            return client.post().uri(url).headers(h -> {
                h.setBearerAuth(token); h.set("Cookie", cookie);
                if (write) { h.set("Origin", request.getHeader("Origin")); h.set("X-CSRF-Token", request.getHeader("X-CSRF-Token")); }
            }).body(body).exchange((sent, response) -> {
                JsonNode payload = response.bodyTo(JsonNode.class);
                String reason = payload == null ? "" : payload.path("reasonCode").asText();
                if (!response.getStatusCode().is2xxSuccessful()) {
                    int status = response.getStatusCode().value();
                    if (status == 401 && "SESSION_INVALID".equals(reason)) throw error(HttpStatus.UNAUTHORIZED, reason);
                    if (status == 403 && Set.of("TENANT_ACCESS_DENIED", "ACCESS_DENIED", "CSRF_INVALID").contains(reason)) throw error(HttpStatus.FORBIDDEN, reason);
                    if (status == 404 && "RESOURCE_NOT_FOUND".equals(reason)) throw error(HttpStatus.NOT_FOUND, reason);
                    throw error(HttpStatus.SERVICE_UNAVAILABLE, "DEPENDENCY_UNAVAILABLE");
                }
                JsonNode data = payload == null ? null : payload.path("data");
                if (payload == null || !"success".equals(payload.path("code").asText()) || !payload.path("successful").isBoolean()
                        || !payload.path("successful").booleanValue() || data == null || !data.isObject()
                        || !data.path("allowed").isBoolean() || !data.path("allowed").booleanValue()
                        || !data.path("tenantId").isTextual() || !tenant.equals(data.path("tenantId").asText())
                        || !data.path("userId").isTextual() || !data.path("userId").asText().matches("[a-f0-9]{24}")
                        || !data.path("csrfVerified").isBoolean() || (write && !data.path("csrfVerified").booleanValue())
                        || (courseId != null && (!data.path("courseId").isTextual() || !courseId.equals(data.path("courseId").asText()))))
                    throw error(HttpStatus.SERVICE_UNAVAILABLE, "DEPENDENCY_UNAVAILABLE");
                return new Actor(tenant, data.path("userId").asText());
            });
        } catch (DocumentException e) { throw e; }
        catch (RuntimeException e) { throw error(HttpStatus.SERVICE_UNAVAILABLE, "DEPENDENCY_UNAVAILABLE"); }
    }
    private static DocumentException error(HttpStatus status, String code) {
        return new DocumentException(status, code, "Không thể xác minh quyền thư viện cá nhân");
    }
}
