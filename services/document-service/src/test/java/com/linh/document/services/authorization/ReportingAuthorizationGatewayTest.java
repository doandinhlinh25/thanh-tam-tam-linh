package com.linh.document.services.authorization;

import static org.junit.jupiter.api.Assertions.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.linh.document.exception.DocumentException;
import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.*;
import org.springframework.mock.web.MockHttpServletRequest;

/** Real HTTP transport: 401 must preserve the distinction between session and service credentials. */
class ReportingAuthorizationGatewayTest {
    final String tenant = "a".repeat(24), actor = "b".repeat(24), course = "c".repeat(24);
    final String token = "reporting-gateway-fixture-service-key-32-characters";
    final AtomicInteger redirects = new AtomicInteger();
    final ObjectMapper mapper = new ObjectMapper();
    HttpServer server;
    ReportingAuthorizationGateway gateway;
    int status;
    String response;
    long delay;
    @BeforeEach void setup() throws Exception {
        status = 200; delay = 0;
        response = mapper.writeValueAsString(Map.of("code", "success", "data", Map.of(
                "tenantId", tenant, "actorId", actor, "scopeFingerprint", "d".repeat(64),
                "courses", List.of(Map.of("id", course)))));
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/authorize", exchange -> {
            assertEquals("Bearer " + token, exchange.getRequestHeaders().getFirst("Authorization"));
            assertEquals("tokenAdmin=fixture", exchange.getRequestHeaders().getFirst("Cookie"));
            assertEquals("ad1_fixture", exchange.getRequestHeaders().getFirst("X-Actor-Delegation"));
            var payload = mapper.readTree(exchange.getRequestBody());
            assertEquals(tenant, payload.path("tenantId").asText());
            assertEquals(course, payload.path("courseId").asText());
            assertFalse(payload.has("actorId"));
            if (delay > 0) try { Thread.sleep(delay); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
            if (status == 302) exchange.getResponseHeaders().set("Location", "/redirect-target");
            byte[] bytes = response.getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            try {
                exchange.sendResponseHeaders(status, bytes.length);
                exchange.getResponseBody().write(bytes);
            } finally { exchange.close(); }
        });
        server.createContext("/redirect-target", exchange -> {
            redirects.incrementAndGet(); exchange.sendResponseHeaders(500, -1); exchange.close();
        });
        server.start();
        gateway = new ReportingAuthorizationGateway("http://127.0.0.1:" + server.getAddress().getPort() + "/authorize", token);
    }
    @AfterEach void close() { server.stop(0); }
    MockHttpServletRequest request() {
        var request = new MockHttpServletRequest();
        request.addHeader("Cookie", "tokenAdmin=fixture"); request.addHeader("X-Actor-Delegation", "ad1_fixture");
        request.addHeader("Origin", "https://web.test"); request.addHeader("X-CSRF-Token", "csrf-fixture");
        return request;
    }
    void expect(int expectedStatus, String expectedCode) {
        var error = assertThrows(DocumentException.class, () -> gateway.authorize(request(), tenant, course, false));
        assertEquals(expectedStatus, error.status().value()); assertEquals(expectedCode, error.code());
    }
    @Test void successPreservesTrustedScope() {
        assertEquals(actor, gateway.authorize(request(), tenant, course, false).path("actorId").asText());
    }
    @Test void sessionFailureIs401ButBadServiceOrUnknownErrorIs503() {
        status = 401;
        response = "{\"code\":\"error\",\"reasonCode\":\"SESSION_INVALID\"}";
        expect(401, "SESSION_INVALID");
        for (String reason : List.of("SERVICE_CREDENTIAL_INVALID", "UNKNOWN", "")) {
            response = "{\"code\":\"error\",\"reasonCode\":\"" + reason + "\"}";
            expect(503, "DEPENDENCY_UNAVAILABLE");
        }
    }
    @Test void permissionAndMissingResourceKeepTheirStatus() {
        status = 403; response = "{\"code\":\"error\",\"reasonCode\":\"ACCESS_DENIED\"}";
        expect(403, "ACCESS_DENIED");
        status = 404; response = "{\"code\":\"error\",\"reasonCode\":\"RESOURCE_NOT_FOUND\"}";
        expect(404, "RESOURCE_NOT_FOUND");
    }
    @Test void malformedOrMismatchedSuccessNeverAuthorizes() {
        for (String body : List.of("invalid-json", "[]", "null", "{\"code\":\"success\",\"data\":{}}",
                response.replace(tenant, "e".repeat(24)), response.replace(course, "f".repeat(24)))) {
            response = body; expect(503, "DEPENDENCY_UNAVAILABLE");
        }
    }
    @Test void redirectsNeverForwardServiceCredential() {
        status = 302; response = "{}";
        expect(503, "DEPENDENCY_UNAVAILABLE"); assertEquals(0, redirects.get());
    }
    @Test void dependencyTimeoutIsBoundedAndNotReportedAsLogout() {
        delay = 3500;
        long start = System.nanoTime();
        expect(503, "DEPENDENCY_UNAVAILABLE");
        assertTrue(java.time.Duration.ofNanos(System.nanoTime() - start).toMillis() < 4500);
    }
}
