package com.linh.document.services.storage;

import com.fasterxml.jackson.databind.JsonNode;
import com.linh.document.exception.DocumentException;
import java.time.Duration;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

/** Only Tenant supplies storage policy and tenant-wide reporting authority. */
@Component
public class StoragePolicyGateway {
    private final RestClient client;
    private final String url, token;
    public StoragePolicyGateway(@Value("${document.storage.tenant-url:}") String url,
            @Value("${document.authorization.token:}") String token) {
        this.url = url; this.token = token;
        var http = java.net.http.HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3))
                .followRedirects(java.net.http.HttpClient.Redirect.NEVER).build();
        var factory = new JdkClientHttpRequestFactory(http); factory.setReadTimeout(Duration.ofSeconds(3));
        client = RestClient.builder().requestFactory(factory).build();
    }
    public long limit(String tenant) {
        var data = call("policy", tenant, null);
        var limit = data.path("limitBytes");
        if (!limit.isIntegralNumber() || !limit.canConvertToLong() || limit.asLong() < 1 || limit.asLong() > 9007199254740991L) throw unavailable();
        return limit.asLong();
    }
    public String authorize(String tenant, String cookie) {
        var data = call("authorize", tenant, cookie);
        if (!data.path("actorId").asText().matches("[a-f0-9]{24}") ||
                !java.util.Set.of("tenant_owner", "tenant_admin").contains(data.path("role").asText())) throw unavailable();
        return data.path("actorId").asText();
    }
    private JsonNode call(String operation, String tenant, String cookie) {
        if (url.isBlank() || token.length() < 32 || tenant == null || !tenant.matches("[a-f0-9]{24}")) throw unavailable();
        try {
            return client.post().uri(url.replaceAll("/+$", "") + "/internal/storage/" + operation)
                    .headers(h -> { h.setBearerAuth(token); if (cookie != null) h.set("Cookie", cookie); })
                    .body(Map.of("tenantId", tenant)).exchange((sent, response) -> {
                        JsonNode body = response.bodyTo(JsonNode.class);
                        if (!response.getStatusCode().is2xxSuccessful()) {
                            String reason = body == null ? "" : body.path("reasonCode").asText();
                            int status = response.getStatusCode().value();
                            if (cookie != null && ((status == 401 && "SESSION_INVALID".equals(reason)) ||
                                    (status == 403 && "ACCESS_DENIED".equals(reason))))
                                throw new DocumentException(HttpStatus.valueOf(status), reason, "Không có quyền xem dung lượng");
                            throw unavailable();
                        }
                        if (body == null || !"success".equals(body.path("code").asText()) || !tenant.equals(body.path("data").path("tenantId").asText())) throw unavailable();
                        return body.path("data");
                    });
        } catch (DocumentException e) { throw e; }
        catch (RuntimeException e) { throw unavailable(); }
    }
    private static DocumentException unavailable() {
        return new DocumentException(HttpStatus.SERVICE_UNAVAILABLE, "STORAGE_POLICY_UNAVAILABLE", "Chưa xác minh được hạn mức dung lượng");
    }
}
