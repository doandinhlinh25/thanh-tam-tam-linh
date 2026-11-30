package com.linh.document.services.authorization.impl;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.linh.document.exception.DocumentException;
import com.linh.document.services.authorization.AuthorizedActor;
import com.linh.document.services.authorization.IDelegatedCourseAuthorizationGateway;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.nio.ByteBuffer;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.Flow;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import com.fasterxml.jackson.core.JsonProcessingException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

/** Document-to-Tenant adapter; never forwards a browser session or accepts caller-supplied actor IDs. */
@Component
@ConditionalOnProperty(name = "document.delegation.enabled", havingValue = "true")
public class HttpDelegatedCourseAuthorizationGatewayImpl implements IDelegatedCourseAuthorizationGateway {
    private static final String ACTION = "chat:ask";
    private static final String AUDIENCE = "document";
    private static final String REFERENCE_HEADER = "X-Actor-Delegation";
    private static final String ID_PATTERN = "^[a-f0-9]{24}$";
    private static final String REFERENCE_PATTERN = "^ad1_[A-Za-z0-9_-]{43}$";
    private static final int MAX_RESPONSE_BYTES = 16384;
    private static final Set<String> DENIED_CODES = Set.of("ACTOR_DELEGATION_INVALID", "ACTOR_SESSION_INVALID",
            "ACTOR_DELEGATION_SCOPE_MISMATCH", "COURSE_ACCESS_DENIED");
    private final URI url;
    private final String serviceToken;
    private final Duration timeout;
    private final ObjectMapper mapper;
    private final HttpClient client;

    /**
     * Configure an internal Tenant endpoint. Redirects are never followed with service credentials.
     *
     * @param url Tenant /internal/authorization/actor-delegation URL
     * @param serviceToken Document-only credential, not a Retrieval/Chat token or JWT secret
     * @param timeoutMs bounded network timeout,1–10000 milliseconds
     * @param mapper JSON protocol decoder
     */
    public HttpDelegatedCourseAuthorizationGatewayImpl(
            @Value("${document.delegation.url}") String url,
            @Value("${document.authorization.token}") String serviceToken,
            @Value("${document.delegation.timeout-ms}") long timeoutMs, ObjectMapper mapper) {
        this.url = URI.create(url);
        if (this.url.getScheme() == null || !(Set.of("http", "https").contains(this.url.getScheme())) || this.url.getHost() == null
                || this.url.getUserInfo() != null || this.url.getQuery() != null || this.url.getFragment() != null
                || serviceToken == null || serviceToken.length() < 32 || timeoutMs < 1 || timeoutMs > 10000) {
            throw new IllegalArgumentException("Invalid Actor Delegation configuration");
        }
        this.serviceToken = serviceToken;
        this.timeout = Duration.ofMillis(timeoutMs);
        this.mapper = mapper;
        this.client = HttpClient.newBuilder().connectTimeout(timeout).followRedirects(HttpClient.Redirect.NEVER).build();
    }

    /** {@inheritDoc} */
    @Override
    public AuthorizedActor authorize(String tenantId, String courseId, String actorDelegation) {
        String tenant = normalizeId(tenantId);
        String course = normalizeId(courseId);
        if (actorDelegation == null || !actorDelegation.matches(REFERENCE_PATTERN)) {
            throw failure(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED");
        }
        try {
            HttpRequest request = HttpRequest.newBuilder(url).timeout(timeout)
                    .header("Authorization", "Bearer " + serviceToken)
                    .header(REFERENCE_HEADER, actorDelegation).header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(mapper.writeValueAsString(
                            Map.of("tenantId", tenant, "courseId", course, "action", ACTION)))).build();
            var pending = client.sendAsync(request, ignored -> new LimitedBodySubscriber());
            HttpResponse<byte[]> response;
            try {
                // Bound the entire exchange, including slow response bodies after headers arrive.
                response = pending.get(timeout.toMillis(), TimeUnit.MILLISECONDS);
            } catch (TimeoutException error) {
                pending.cancel(true);
                throw failure(HttpStatus.SERVICE_UNAVAILABLE, "TENANT_DEPENDENCY_UNAVAILABLE");
            }
            if (response.statusCode() == HttpStatus.UNAUTHORIZED.value()) {
                throw failure(HttpStatus.SERVICE_UNAVAILABLE, "TENANT_SERVICE_CREDENTIAL_INVALID");
            }
            if (response.statusCode() != HttpStatus.OK.value() && response.statusCode() != HttpStatus.FORBIDDEN.value()) {
                throw failure(HttpStatus.SERVICE_UNAVAILABLE, "TENANT_DEPENDENCY_UNAVAILABLE");
            }
            JsonNode envelope = mapper.readTree(response.body());
            if (response.statusCode() == HttpStatus.FORBIDDEN.value()) {
                String code = envelope == null ? "" : envelope.path("error").path("errorCode").asText();
                if (!DENIED_CODES.contains(code) || !envelope.path("successful").isBoolean()
                        || envelope.path("successful").booleanValue() || !envelope.path("data").isNull()) throw invalidResponse();
                throw failure(HttpStatus.FORBIDDEN, code);
            }
            if (envelope == null || !envelope.path("successful").isBoolean()
                    || !envelope.path("successful").booleanValue() || !envelope.path("error").isNull()) {
                throw invalidResponse();
            }
            JsonNode data = envelope.path("data");
            if (!data.isObject() || !List.of("actorId", "tenantId", "courseId", "action", "audience", "expiresAt", "checkedAt")
                    .stream().allMatch(field -> data.path(field).isTextual())
                    || !data.path("allowed").isBoolean() || !data.path("allowed").booleanValue()
                    || !tenant.equals(data.path("tenantId").asText()) || !course.equals(data.path("courseId").asText())
                    || !ACTION.equals(data.path("action").asText()) || !AUDIENCE.equals(data.path("audience").asText())
                    || !data.path("actorId").asText().matches(ID_PATTERN)) {
                throw invalidResponse();
            }
            Instant expiresAt = Instant.parse(data.path("expiresAt").asText());
            Instant checkedAt = Instant.parse(data.path("checkedAt").asText());
            if (!expiresAt.isAfter(Instant.now()) || checkedAt.isAfter(Instant.now().plusSeconds(5))
                    || checkedAt.isBefore(Instant.now().minusSeconds(5))) {
                throw invalidResponse();
            }
            return new AuthorizedActor(data.path("actorId").asText(), tenant, course, expiresAt, checkedAt);
        } catch (DocumentException error) {
            throw error;
        } catch (JsonProcessingException | DateTimeParseException error) {
            throw invalidResponse();
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            throw failure(HttpStatus.SERVICE_UNAVAILABLE, "TENANT_DEPENDENCY_UNAVAILABLE");
        } catch (Exception error) {
            throw failure(HttpStatus.SERVICE_UNAVAILABLE, "TENANT_DEPENDENCY_UNAVAILABLE");
        }
    }

    /** Bounded subscriber keeps the request deadline active until the complete body is received. */
    private static final class LimitedBodySubscriber implements HttpResponse.BodySubscriber<byte[]> {
        private final HttpResponse.BodySubscriber<byte[]> delegate = HttpResponse.BodySubscribers.ofByteArray();
        private Flow.Subscription subscription;
        private long received;

        @Override public CompletionStage<byte[]> getBody() { return delegate.getBody(); }
        @Override public void onSubscribe(Flow.Subscription value) {
            subscription = value;
            delegate.onSubscribe(value);
        }
        @Override public void onNext(List<ByteBuffer> buffers) {
            received += buffers.stream().mapToLong(ByteBuffer::remaining).sum();
            if (received > MAX_RESPONSE_BYTES) {
                subscription.cancel();
                delegate.onError(new IOException("Authorization response exceeds limit"));
                return;
            }
            delegate.onNext(buffers);
        }
        @Override public void onError(Throwable error) { delegate.onError(error); }
        @Override public void onComplete() { delegate.onComplete(); }
    }

    private String normalizeId(String id) {
        if (id == null || !id.toLowerCase(Locale.ROOT).matches(ID_PATTERN)) {
            throw failure(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED");
        }
        return id.toLowerCase(Locale.ROOT);
    }

    private DocumentException invalidResponse() {
        return failure(HttpStatus.SERVICE_UNAVAILABLE, "TENANT_RESPONSE_INVALID");
    }

    private DocumentException failure(HttpStatus status, String code) {
        // Neither reference, credential nor upstream response body is included in the public exception.
        return new DocumentException(status, code, "Không thể xác minh quyền truy cập tài liệu hiện tại");
    }
}
