package com.linh.document.controller;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.linh.document.exception.DocumentErrorHandler;
import com.linh.document.services.authorization.ReportingAuthorizationGateway;
import com.linh.document.services.business.CourseDocumentDeletion;
import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.*;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class CourseDeletionHttpTest {
    private final String tenant = "a".repeat(24), course = "b".repeat(24), actor = "c".repeat(24);
    private final String path = "/api/v1/courses/" + course + "/documents/doc-1";
    private final CourseDocumentDeletion service = mock(CourseDocumentDeletion.class);
    private final AtomicInteger calls = new AtomicInteger();
    private HttpServer server;
    private MockMvc mvc;
    private volatile String reason;

    @BeforeEach void setup() throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/scope", exchange -> {
            var request = new com.fasterxml.jackson.databind.ObjectMapper().readTree(exchange.getRequestBody());
            var headers = exchange.getRequestHeaders();
            assertEquals("document:delete", request.path("action").asText());
            assertEquals(tenant, request.path("tenantId").asText());
            assertEquals(course, request.path("courseId").asText());
            assertEquals("tokenAdmin=test", headers.getFirst("Cookie"));
            if (headers.getFirst("Origin") != null) assertEquals("https://test.local", headers.getFirst("Origin"));
            assertEquals("csrf", headers.getFirst("X-CSRF-Token"));
            calls.incrementAndGet();
            String response = reason != null ? "{\"reasonCode\":\"" + reason + "\"}" : """
                {"code":"success","data":{"tenantId":"%s","actorId":"%s","scopeFingerprint":"%s",
                "action":"document:delete","courses":[{"id":"%s"}]}}
                """.formatted(tenant, actor, "f".repeat(64), course);
            var bytes = response.getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(reason == null ? 200 : 401, bytes.length);
            exchange.getResponseBody().write(bytes);
            exchange.close();
        });
        server.start();
        var gateway = new ReportingAuthorizationGateway("http://127.0.0.1:" + server.getAddress().getPort()
                + "/scope", "s".repeat(40));
        mvc = MockMvcBuilders.standaloneSetup(new CourseDocumentDeletionController(service, gateway))
                .setControllerAdvice(new DocumentErrorHandler()).build();
    }

    @AfterEach void close() { server.stop(0); }

    private MockHttpServletRequestBuilder browser(MockHttpServletRequestBuilder request) {
        return request.header("Cookie", "tokenAdmin=test").header("X-Tenant-Id", tenant)
                .header("Origin", "https://test.local").header("X-CSRF-Token", "csrf");
    }

    @Test void authorizesBothRoutesAndDoesNotCache() throws Exception {
        when(service.accept(tenant, course, "doc-1", actor)).thenReturn(Map.of("status", "DELETING"));
        when(service.progress(tenant, course, "doc-1")).thenReturn(Map.of("status", "DELETED"));
        mvc.perform(browser(delete(path))).andExpect(status().isAccepted()).andExpect(header().string("Cache-Control", "no-store"));
        mvc.perform(browser(get(path + "/deletion"))).andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("DELETED"));
        assertEquals(2, calls.get());
    }

    @Test void rejectsDelegationMissingCsrfAndDuplicateSession() throws Exception {
        mvc.perform(browser(delete(path)).header("X-Actor-Delegation", "opaque")).andExpect(status().isBadRequest());
        when(service.progress(tenant, course, "doc-1")).thenReturn(Map.of("status", "DELETED"));
        mvc.perform(get(path + "/deletion").header("Cookie", "tokenAdmin=test").header("X-Tenant-Id", tenant)
                .header("X-CSRF-Token", "csrf"))
                .andExpect(status().isOk());
        mvc.perform(get(path + "/deletion").header("Cookie", "tokenAdmin=test").header("X-Tenant-Id", tenant))
                .andExpect(status().isForbidden());
        mvc.perform(browser(delete(path)).header("cookie", "tokenAdmin=other")).andExpect(status().isUnauthorized());
        assertEquals(1, calls.get());
        verify(service).progress(tenant, course, "doc-1");
        verify(service, never()).accept(anyString(), anyString(), anyString(), anyString());
    }

    @Test void distinguishesSessionAndDependencyFailure() throws Exception {
        reason = "SESSION_INVALID";
        mvc.perform(browser(delete(path))).andExpect(status().isUnauthorized());
        reason = "SERVICE_CREDENTIAL_INVALID";
        mvc.perform(browser(delete(path))).andExpect(status().isServiceUnavailable());
        verifyNoInteractions(service);
    }
}
