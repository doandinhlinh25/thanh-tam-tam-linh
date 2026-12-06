package com.linh.document.services.authorization;

import com.fasterxml.jackson.databind.JsonNode;
import com.linh.document.exception.DocumentException;
import jakarta.servlet.http.HttpServletRequest;
import java.time.Duration;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

/** Tenant is the sole source of current actor/course reporting scope. */
@Component
public class ReportingAuthorizationGateway {
    private final String url;
    private final String token;
    private final RestClient client;

    public ReportingAuthorizationGateway(@Value("${document.reporting.authorization-url:}") String url,
            @Value("${document.authorization.token}") String token) {
        this.url = url;
        this.token = token;
        var factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(Duration.ofSeconds(3));
        factory.setReadTimeout(Duration.ofSeconds(3));
        client = RestClient.builder().requestFactory(factory).build();
    }

    public JsonNode authorize(HttpServletRequest request, String tenantId, String courseId, boolean write) {
        if (courseId != null && !courseId.matches("[a-f0-9]{24}"))
            throw new DocumentException(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Course không hợp lệ");
        if (url.isBlank() || token.length() < 32 || tenantId == null || !tenantId.matches("[a-f0-9]{24}"))
            throw new DocumentException(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Thiếu selected tenant hợp lệ");
        var payload = new java.util.HashMap<String, Object>();
        payload.put("tenantId", tenantId);
        payload.put("action", write ? "document:upload" : "document:read");
        if (courseId != null) payload.put("courseId", courseId);
        try {
            return client.post().uri(url).headers(headers -> {
                headers.setBearerAuth(token);
                for (String name : new String[]{"cookie", "origin", "x-csrf-token", "x-actor-delegation"}) {
                    String value = request.getHeader(name);
                    if (value != null) headers.set(name, value);
                }
            }).body(payload).exchange((sent, response) -> {
                JsonNode body = response.bodyTo(JsonNode.class);
                if (!response.getStatusCode().is2xxSuccessful()) {
                    int status = response.getStatusCode().value();
                    if ((status == 401 || status == 403 || status == 404) && body != null &&
                            !"SERVICE_CREDENTIAL_INVALID".equals(body.path("reasonCode").asText()))
                        throw new DocumentException(HttpStatus.valueOf(status), status == 401 ? "SESSION_INVALID" : status == 404 ? "RESOURCE_NOT_FOUND" : "ACCESS_DENIED", "Không có quyền truy cập");
                    throw unavailable();
                }
                JsonNode data = body == null ? null : body.path("data");
                if (body == null || !"success".equals(body.path("code").asText()) || data == null ||
                        !tenantId.equals(data.path("tenantId").asText()) || !data.path("actorId").asText().matches("[a-f0-9]{24}") ||
                        !data.path("courses").isArray() || !data.path("scopeFingerprint").asText().matches("[a-f0-9]{64}")) throw unavailable();
                if (courseId != null && (data.path("courses").size() != 1 || !courseId.equals(data.path("courses").get(0).path("id").asText())))
                    throw unavailable();
                return data;
            });
        } catch (DocumentException error) { throw error; }
        catch (RuntimeException error) { throw unavailable(); }
    }

    private DocumentException unavailable() {
        return new DocumentException(HttpStatus.SERVICE_UNAVAILABLE, "DEPENDENCY_UNAVAILABLE", "Service phân quyền chưa sẵn sàng");
    }
}
