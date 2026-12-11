package com.linh.document.controller;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.linh.document.exception.DocumentErrorHandler;
import com.linh.document.services.authorization.PersonalDocumentAuthorizationGateway;
import com.linh.document.services.authorization.PersonalDocumentAuthorizationGateway.Actor;
import com.linh.document.services.business.PersonalDocumentService;
import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import org.bson.Document;
import org.junit.jupiter.api.*;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.servlet.HandlerInterceptor;

/** HTTP/controller + real loopback authorization transport; Tenant authority itself is covered by Node fixtures. */
class PersonalDocumentHttpTest {
    final String tenant = "a".repeat(24), user = "b".repeat(24), id = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
    final String serviceKey = "private-document-http-fixture-32-characters";
    final Actor actor = new Actor(tenant, user);
    final ObjectMapper mapper = new ObjectMapper();
    final AtomicInteger calls = new AtomicInteger();
    HttpServer server;
    MockMvc mvc;
    PersonalDocumentService library;
    String mode;
    byte[] pdf = "%PDF-private-fixture".getBytes(java.nio.charset.StandardCharsets.US_ASCII);
    @BeforeEach void setup() throws Exception {
        mode = "ok"; calls.set(0);
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/context", exchange -> {
            int count = calls.incrementAndGet();
            var body = mapper.readTree(exchange.getRequestBody()); assertEquals(tenant, body.path("tenantId").asText());
            assertEquals("Bearer " + serviceKey, exchange.getRequestHeaders().getFirst("Authorization"));
            int status = 200; Map<String, Object> result;
            if ("bad-service".equals(mode)) { status = 401; result = Map.of("code", "error", "reasonCode", "SERVICE_CREDENTIAL_INVALID"); }
            else if ("revoke".equals(mode) && count > 1) { status = 401; result = Map.of("code", "error", "reasonCode", "SESSION_INVALID"); }
            else if (exchange.getRequestHeaders().getFirst("X-CSRF-Token") != null && !"csrf".equals(exchange.getRequestHeaders().getFirst("X-CSRF-Token"))) {
                status = 403; result = Map.of("code", "error", "reasonCode", "CSRF_INVALID");
            } else result = Map.of("code", "success", "successful", true, "data", Map.of("allowed", true, "tenantId", tenant,
                    "userId", user, "csrfVerified", "csrf".equals(exchange.getRequestHeaders().getFirst("X-CSRF-Token"))));
            byte[] bytes = mapper.writeValueAsBytes(result); exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(status, bytes.length); exchange.getResponseBody().write(bytes); exchange.close();
        }); server.start();
        var gateway = new PersonalDocumentAuthorizationGateway("http://127.0.0.1:" + server.getAddress().getPort() + "/context", serviceKey, "https://web.test");
        library = mock(PersonalDocumentService.class); when(library.maxBytes()).thenReturn(1048576);
        when(library.upload(eq(actor), anyString(), anyString(), isNull(), any(byte[].class))).thenReturn(Map.of("id", id, "accessScope", "PERSONAL"));
        when(library.list(eq(actor), anyString(), isNull(), isNull(), anyInt(), anyInt())).thenReturn(Map.of("items", List.of(), "total", 0));
        when(library.find(eq(actor), eq(id), eq(false))).thenReturn(new Document("_id", id).append("fileName", "private.pdf").append("tenantId", tenant)
                .append("format", "PDF").append("contentType", "application/pdf")
                .append("status", "UPLOADED").append("ownerUserId", user).append("storageKey", "private-bucket-secret"));
        when(library.content(actor, id)).thenReturn(pdf);
        mvc = MockMvcBuilders.standaloneSetup(new PersonalDocumentController(library, gateway)).setControllerAdvice(new DocumentErrorHandler())
                .addInterceptors(new HandlerInterceptor() {
                    @Override public boolean preHandle(jakarta.servlet.http.HttpServletRequest req, jakarta.servlet.http.HttpServletResponse res, Object handler) {
                        req.setAttribute("personalActor", gateway.authorize(req, null)); return true;
                    }
                }).build();
    }
    @AfterEach void close() { server.stop(0); }
    MockMultipartFile file() { return new MockMultipartFile("file", "private.pdf", "application/pdf", pdf); }
    @Test void uploadUsesTrustedOwnerAndRejectsSpoofedMultipartFields() throws Exception {
        mvc.perform(multipart("/api/v1/personal-documents").file(file()).header("Cookie", "tokenAdmin=session")
                .header("X-Tenant-Id", tenant).header("Origin", "https://web.test").header("X-CSRF-Token", "csrf")
                .header("Idempotency-Key", "upload").param("ownerUserId", "c".repeat(24))).andExpect(status().isBadRequest());
        verify(library, never()).upload(any(), any(), any(), any(), any());
        mvc.perform(multipart("/api/v1/personal-documents").file(file()).header("Cookie", "tokenAdmin=session")
                .header("X-Tenant-Id", tenant).header("Origin", "https://web.test").header("X-CSRF-Token", "csrf")
                .header("Idempotency-Key", "upload")).andExpect(status().isAccepted()).andExpect(jsonPath("$.data.accessScope").value("PERSONAL"));
        verify(library).upload(eq(actor), eq("upload"), eq("private.pdf"), isNull(), any(byte[].class));
    }
    @Test void mutationsRequireOriginAndCsrfBeforeStorage() throws Exception {
        mvc.perform(multipart("/api/v1/personal-documents").file(file()).header("Cookie", "tokenAdmin=session").header("X-Tenant-Id", tenant))
                .andExpect(status().isForbidden());
        mvc.perform(delete("/api/v1/personal-documents/" + id).header("Cookie", "tokenAdmin=session").header("X-Tenant-Id", tenant)
                .header("Origin", "https://web.test").header("X-CSRF-Token", "wrong")).andExpect(status().isForbidden());
        verify(library, never()).delete(any(), any()); verify(library, never()).upload(any(), any(), any(), any(), any());
    }
    @Test void pdfViewIsAuthenticatedAndDoesNotExposeStorageOrOwner() throws Exception {
        mvc.perform(get("/api/v1/personal-documents/" + id).header("Cookie", "tokenAdmin=session").header("X-Tenant-Id", tenant))
                .andExpect(status().isOk()).andExpect(jsonPath("$.data.storageKey").doesNotExist()).andExpect(jsonPath("$.data.ownerUserId").doesNotExist());
        mvc.perform(get("/api/v1/personal-documents/" + id + "/content").header("Cookie", "tokenAdmin=session").header("X-Tenant-Id", tenant))
                .andExpect(status().isOk()).andExpect(content().contentType(MediaType.APPLICATION_PDF)).andExpect(content().bytes(pdf))
                .andExpect(header().string("Cache-Control", "no-store")).andExpect(header().string("X-Content-Type-Options", "nosniff"));
        mvc.perform(get("/api/v1/personal-documents/" + id).header("Cookie", "tokenAdmin=a; tokenAdmin=b").header("X-Tenant-Id", tenant))
                .andExpect(status().isUnauthorized());
    }
    @Test void serviceMisconfigurationDoesNotBecomeLogoutAndReadRechecksSession() throws Exception {
        mode = "bad-service";
        mvc.perform(get("/api/v1/personal-documents").header("Cookie", "tokenAdmin=session").header("X-Tenant-Id", tenant))
                .andExpect(status().isServiceUnavailable());
        mode = "revoke"; calls.set(0);
        mvc.perform(get("/api/v1/personal-documents").header("Cookie", "tokenAdmin=session").header("X-Tenant-Id", tenant))
                .andExpect(status().isUnauthorized());
    }
    @Test void docxContentIsAnAuthenticatedAttachmentRatherThanHtmlOrPublicUrl() throws Exception {
        when(library.find(eq(actor), eq(id), eq(false))).thenReturn(new Document("_id", id).append("fileName", "private.docx")
                .append("format", "DOCX").append("contentType", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"));
        mvc.perform(get("/api/v1/personal-documents/" + id + "/content").header("Cookie", "tokenAdmin=session").header("X-Tenant-Id", tenant))
                .andExpect(status().isOk()).andExpect(content().contentType("application/vnd.openxmlformats-officedocument.wordprocessingml.document"))
                .andExpect(header().string("Content-Disposition", org.hamcrest.Matchers.startsWith("attachment;")))
                .andExpect(header().string("Cache-Control", "no-store"));
    }
    @Test void enabledPrivateWorkerCannotReuseCourseOrTenantCredential() {
        var gateway = mock(PersonalDocumentAuthorizationGateway.class);
        assertThrows(IllegalArgumentException.class, () -> new com.linh.document.configuration.PersonalDocumentConfiguration(
                gateway, "https://web.test", true, serviceKey, serviceKey, "course-worker-fixture-32-characters"));
        assertThrows(IllegalArgumentException.class, () -> new com.linh.document.configuration.PersonalDocumentConfiguration(
                gateway, "https://web.test", true, "", serviceKey, ""));
    }
}
