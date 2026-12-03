package com.linh.document.services.authorization.impl;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.linh.document.exception.DocumentException;
import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;

class HttpDelegatedCourseAuthorizationGatewayImplTest {
    private static final String TENANT = "507f1f77bcf86cd799439011";
    private static final String COURSE = "507f1f77bcf86cd799439012";
    private static final String ACTOR = "507f1f77bcf86cd799439013";
    private static final String REFERENCE = "ad1_" + "A".repeat(43);
    private static final String CREDENTIAL = "document-actor-test-token-at-least-32-characters";
    private final ObjectMapper mapper = new ObjectMapper();
    private final AtomicReference<String> body = new AtomicReference<>();
    private final AtomicInteger status = new AtomicInteger(200);
    private final AtomicInteger requests = new AtomicInteger();
    private final AtomicInteger bodyDelayMs = new AtomicInteger();
    private final AtomicReference<String> cookie = new AtomicReference<>();
    private final AtomicReference<String> bearer = new AtomicReference<>();
    private final AtomicReference<String> reference = new AtomicReference<>();
    private final AtomicReference<String> received = new AtomicReference<>();
    private HttpServer server;
    private HttpDelegatedCourseAuthorizationGatewayImpl gateway;

    @BeforeEach void setUp() throws Exception {
        body.set(allowed(Map.of()));
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/internal/authorization/actor-delegation", exchange -> {
            requests.incrementAndGet();
            cookie.set(exchange.getRequestHeaders().getFirst("Cookie"));
            bearer.set(exchange.getRequestHeaders().getFirst("Authorization"));
            reference.set(exchange.getRequestHeaders().getFirst("X-Actor-Delegation"));
            received.set(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            if (status.get() == 302) exchange.getResponseHeaders().set("Location", "/redirect-must-not-be-called");
            byte[] bytes = body.get().getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(status.get(), bytes.length);
            if (bodyDelayMs.get() > 0) {
                try { Thread.sleep(bodyDelayMs.get()); }
                catch (InterruptedException error) { Thread.currentThread().interrupt(); }
            }
            try (var output = exchange.getResponseBody()) { output.write(bytes); }
        });
        server.start();
        gateway = new HttpDelegatedCourseAuthorizationGatewayImpl("http://127.0.0.1:" + server.getAddress().getPort()
                + "/internal/authorization/actor-delegation", CREDENTIAL, 3000, mapper);
    }

    @AfterEach void tearDown() { server.stop(0); }

    private String allowed(Map<String, ?> overrides) throws Exception {
        var data = new java.util.HashMap<String, Object>();
        data.putAll(Map.of("allowed", true, "tenantId", TENANT, "courseId", COURSE, "actorId", ACTOR,
                "action", "chat:ask", "audience", "document", "expiresAt", Instant.now().plusSeconds(60).toString(),
                "checkedAt", Instant.now().toString()));
        data.putAll(overrides);
        return mapper.writeValueAsString(Map.of("successful", true, "data", data)).replaceFirst("}$", ",\"error\":null}");
    }

    @Test void checksIdentityScopeWithoutForwardingBrowserCookie() throws Exception {
        var actor = gateway.authorize(TENANT, COURSE, REFERENCE);
        assertEquals(ACTOR, actor.actorId());
        assertEquals(TENANT, actor.tenantId());
        assertNull(cookie.get());
        assertEquals("Bearer " + CREDENTIAL, bearer.get());
        assertEquals(REFERENCE, reference.get());
        assertEquals(mapper.readTree("{\"tenantId\":\"" + TENANT + "\",\"courseId\":\"" + COURSE
                + "\",\"action\":\"chat:ask\"}"), mapper.readTree(received.get()));
    }

    @Test void secondCheckObservesRevocationInsteadOfCachingPermission() {
        gateway.authorize(TENANT, COURSE, REFERENCE);
        status.set(403);
        body.set("{\"successful\":false,\"data\":null,\"error\":{\"errorCode\":\"COURSE_ACCESS_DENIED\"}}");
        var error = assertThrows(DocumentException.class, () -> gateway.authorize(TENANT, COURSE, REFERENCE));
        assertEquals(HttpStatus.FORBIDDEN, error.status());
        assertEquals("COURSE_ACCESS_DENIED", error.code());
        assertEquals(2, requests.get());
    }

    @Test void rejectsResponseScopeAudienceActorAndExpirationMismatch() throws Exception {
        for (Map<String, ?> patch : java.util.List.of(Map.of("tenantId", ACTOR), Map.of("courseId", ACTOR),
                Map.of("actorId", "untrusted"), Map.of("audience", "retrieval"), Map.of("action", "document:read"),
                Map.of("allowed", false), Map.of("allowed", "true"), Map.of("expiresAt", Instant.EPOCH.toString()),
                Map.of("checkedAt", Instant.now().plusSeconds(30).toString()))) {
            body.set(allowed(patch));
            var error = assertThrows(DocumentException.class, () -> gateway.authorize(TENANT, COURSE, REFERENCE));
            assertEquals("TENANT_RESPONSE_INVALID", error.code());
        }
    }

    @Test void serviceCredentialFailureIsDependency503NotBrowserLogout401() {
        status.set(401);
        body.set("not-json");
        var error = assertThrows(DocumentException.class, () -> gateway.authorize(TENANT, COURSE, REFERENCE));
        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, error.status());
        assertEquals("TENANT_SERVICE_CREDENTIAL_INVALID", error.code());
        assertFalse(error.getMessage().contains(REFERENCE));
        assertFalse(error.getMessage().contains(CREDENTIAL));
    }

    @Test void propagatesOnlyKnownDelegationDenials() {
        status.set(403);
        for (String code : java.util.List.of("ACTOR_DELEGATION_INVALID", "ACTOR_SESSION_INVALID", "ACTOR_DELEGATION_SCOPE_MISMATCH")) {
            body.set("{\"successful\":false,\"data\":null,\"error\":{\"errorCode\":\"" + code + "\"}}");
            assertEquals(code, assertThrows(DocumentException.class,
                    () -> gateway.authorize(TENANT, COURSE, REFERENCE)).code());
        }
        body.set("{\"error\":{\"errorCode\":\"unknown\"}}");
        assertEquals("TENANT_RESPONSE_INVALID", assertThrows(DocumentException.class,
                () -> gateway.authorize(TENANT, COURSE, REFERENCE)).code());
    }

    @Test void rejectsBadInputBeforeNetworkAndMalformedUpstream() {
        assertThrows(DocumentException.class, () -> gateway.authorize("bad", COURSE, REFERENCE));
        assertThrows(DocumentException.class, () -> gateway.authorize(TENANT, COURSE, "tokenAdmin=not-a-reference"));
        assertEquals(0, requests.get());
        body.set("not-json");
        assertEquals("TENANT_RESPONSE_INVALID", assertThrows(DocumentException.class,
                () -> gateway.authorize(TENANT, COURSE, REFERENCE)).code());
    }

    @Test void neverFollowsRedirectsWithServiceOrActorCredentials() {
        status.set(302);
        assertEquals("TENANT_DEPENDENCY_UNAVAILABLE", assertThrows(DocumentException.class,
                () -> gateway.authorize(TENANT, COURSE, REFERENCE)).code());
        assertEquals(1, requests.get());
    }

    @Test void boundsResponseSizeAndHandlesNetworkOutage() {
        body.set("x".repeat(20000));
        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, assertThrows(DocumentException.class,
                () -> gateway.authorize(TENANT, COURSE, REFERENCE)).status());
        server.stop(0);
        assertEquals("TENANT_DEPENDENCY_UNAVAILABLE", assertThrows(DocumentException.class,
                () -> gateway.authorize(TENANT, COURSE, REFERENCE)).code());
    }

    @Test void timeoutAlsoBoundsABodyThatStallsAfterHeaders() {
        bodyDelayMs.set(1500);
        gateway = new HttpDelegatedCourseAuthorizationGatewayImpl("http://127.0.0.1:" + server.getAddress().getPort()
                + "/internal/authorization/actor-delegation", CREDENTIAL, 100, mapper);
        long started = System.nanoTime();
        assertEquals("TENANT_DEPENDENCY_UNAVAILABLE", assertThrows(DocumentException.class,
                () -> gateway.authorize(TENANT, COURSE, REFERENCE)).code());
        assertTrue((System.nanoTime() - started) / 1_000_000 < 1000);
    }

    @Test void rejectsInvalidConfigurationWithoutExposingCredential() {
        for (String url : java.util.List.of("", "/relative", "file:///tmp/auth", "http://user:pass@localhost/check")) {
            assertThrows(IllegalArgumentException.class,
                    () -> new HttpDelegatedCourseAuthorizationGatewayImpl(url, CREDENTIAL, 3000, mapper));
        }
        assertThrows(IllegalArgumentException.class, () -> new HttpDelegatedCourseAuthorizationGatewayImpl(
                "http://localhost/check", "short", 3000, mapper));
    }
}
