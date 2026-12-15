package com.linh.document.controller;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.linh.document.exception.DocumentErrorHandler;
import com.linh.document.exception.DocumentException;
import com.linh.document.services.authorization.*;
import com.linh.document.services.business.*;
import java.util.*;
import org.junit.jupiter.api.*;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

/** Controller/interceptor contract tests; native Mongo tests verify actual acceptance and fencing. */
class DocumentVersionHttpTest {
    final String tenant = "a".repeat(24), course = "b".repeat(24), actor = "c".repeat(24);
    final String root = "/api/v1/courses/" + course + "/documents/doc-one/versions";
    DocumentVersionService versions;
    ReportingAuthorizationGateway gateway;
    MockMvc mvc;
    @BeforeEach void setup() throws Exception {
        versions = mock(DocumentVersionService.class); gateway = mock(ReportingAuthorizationGateway.class);
        when(gateway.authorizeAction(any(), eq(tenant), eq(course), anyString())).thenAnswer(call -> new ObjectMapper().valueToTree(Map.of(
                "actorId", actor, "tenantId", tenant, "scopeFingerprint", "d".repeat(64), "action", call.getArgument(3))));
        when(versions.list(tenant, course, "doc-one", 1, 20)).thenReturn(Map.of("items", List.of(), "total", 0));
        when(versions.replace(eq(tenant), eq(course), eq("doc-one"), eq(actor), anyString(), eq(1), anyString(), any(), any()))
                .thenAnswer(call -> { ((Runnable) call.getArgument(8)).run(); return Map.of("state", "ACCEPTED", "acceptedVersion", 2); });
        when(versions.purge(tenant, course, "doc-one", 1, 2, actor)).thenReturn(Map.of("state", "PURGING"));
        mvc = MockMvcBuilders.standaloneSetup(new DocumentVersionController(versions, gateway))
                .setControllerAdvice(new DocumentErrorHandler()).addInterceptors(new DocumentVersionAuthorization(gateway, versions)).build();
    }
    MockMultipartFile file() { return new MockMultipartFile("file", "two.pdf", "application/pdf", "%PDF-test".getBytes()); }
    @Test void readUsesCurrentScopeAndDoesNotExposeSources() throws Exception {
        mvc.perform(get(root).header("Cookie", "tokenAdmin=valid").header("X-Tenant-Id", tenant)).andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "no-store")).andExpect(jsonPath("$.data.items").isArray());
        verify(gateway, times(2)).authorizeAction(any(), eq(tenant), eq(course), eq("document:read"));
        mvc.perform(get(root).header("Cookie", "tokenAdmin=a; tokenAdmin=b").header("X-Tenant-Id", tenant)).andExpect(status().isUnauthorized());
        mvc.perform(get(root).header("Cookie", "tokenAdmin=valid").header("X-Tenant-Id", tenant).param("actorId", actor)).andExpect(status().isBadRequest());
    }
    @Test void unauthorizedMultipartNeverReadsBytesOrAcceptsVersion() throws Exception {
        var unread = spy(file());
        mvc.perform(multipart(root).file(unread).param("expectedVersion", "1").header("X-Tenant-Id", tenant)).andExpect(status().isUnauthorized());
        mvc.perform(multipart(root).file(unread).param("expectedVersion", "1").header("Cookie", "tokenAdmin=valid").header("X-Tenant-Id", tenant)).andExpect(status().isForbidden());
        verify(unread, never()).getBytes(); verify(versions, never()).replace(any(), any(), any(), any(), any(), anyInt(), any(), any(), any());
    }
    @Test void replaceUsesUploadActionAndRechecksAfterStorage() throws Exception {
        mvc.perform(multipart(root).file(file()).param("expectedVersion", "1").header("Cookie", "tokenAdmin=valid")
                .header("X-Tenant-Id", tenant).header("Origin", "https://web.test").header("X-CSRF-Token", "csrf").header("Idempotency-Key", "replace"))
                .andExpect(status().isAccepted()).andExpect(jsonPath("$.data.acceptedVersion").value(2));
        verify(gateway, times(2)).authorizeAction(any(), eq(tenant), eq(course), eq("document:upload"));
        mvc.perform(multipart(root).file(file()).param("expectedVersion", "1").param("actorId", actor).header("Cookie", "tokenAdmin=valid")
                .header("X-Tenant-Id", tenant).header("Origin", "https://web.test").header("X-CSRF-Token", "csrf").header("Idempotency-Key", "spoof"))
                .andExpect(status().isBadRequest());
    }
    @Test void revokedSessionAtRecheckCannotReturnAcceptance() throws Exception {
        var good = new ObjectMapper().valueToTree(Map.of("actorId", actor, "tenantId", tenant, "scopeFingerprint", "d".repeat(64), "action", "document:upload"));
        when(gateway.authorizeAction(any(), eq(tenant), eq(course), eq("document:upload"))).thenReturn(good)
                .thenThrow(new DocumentException(HttpStatus.UNAUTHORIZED, "SESSION_INVALID", "Session revoked"));
        mvc.perform(multipart(root).file(file()).param("expectedVersion", "1").header("Cookie", "tokenAdmin=valid").header("X-Tenant-Id", tenant)
                .header("Origin", "https://web.test").header("X-CSRF-Token", "csrf").header("Idempotency-Key", "replace")).andExpect(status().isUnauthorized());
    }
    @Test void missingMultipartFileIsAClientErrorAndNeverAcceptsARevision() throws Exception {
        for (boolean wrongName : List.of(false, true)) {
            var request = multipart(root);
            request.param("expectedVersion", "1").header("Cookie", "tokenAdmin=valid").header("X-Tenant-Id", tenant)
                    .header("Origin", "https://web.test").header("X-CSRF-Token", "csrf").header("Idempotency-Key", "missing-file");
            if (wrongName) request.file(new MockMultipartFile("attachment", "two.pdf", "application/pdf", "%PDF-test".getBytes()));
            mvc.perform(request).andExpect(status().isBadRequest()).andExpect(jsonPath("$.error.errorCode").value("VALIDATION_FAILED"));
        }
        verify(versions, never()).replace(any(), any(), any(), any(), any(), anyInt(), any(), any(), any());
    }
    @Test void purgeRequiresDeletePermissionAndStrictBody() throws Exception {
        mvc.perform(post(root + "/1/purge").contentType("application/json").content("{\"expectedVersion\":2}").header("Cookie", "tokenAdmin=valid")
                .header("X-Tenant-Id", tenant).header("Origin", "https://web.test").header("X-CSRF-Token", "csrf"))
                .andExpect(status().isAccepted()).andExpect(jsonPath("$.data.state").value("PURGING"));
        verify(gateway, times(2)).authorizeAction(any(), eq(tenant), eq(course), eq("document:delete"));
        mvc.perform(post(root + "/1/restore").contentType("application/json").content("{\"expectedVersion\":2,\"storageKey\":\"other\"}")
                .header("Cookie", "tokenAdmin=valid").header("X-Tenant-Id", tenant).header("Origin", "https://web.test").header("X-CSRF-Token", "csrf"))
                .andExpect(status().isBadRequest());
    }
    @Test void internalCleanupNeedsDedicatedCredentialAndExplicitVectorConfirmation() throws Exception {
        var cleanup = mock(DocumentVersionCleanup.class); String token = "fixture-version-cleanup-credential-32-characters";
        var internal = MockMvcBuilders.standaloneSetup(new DocumentVersionCleanupController(cleanup, token)).setControllerAdvice(new DocumentErrorHandler()).build();
        when(cleanup.claimVectors()).thenReturn(Map.of("items", List.of()));
        internal.perform(post("/internal/document-versions/cleanup/claim").contentType("application/json").content("{}"))
                .andExpect(status().isUnauthorized()).andExpect(jsonPath("$.error.errorCode").value("SERVICE_CREDENTIAL_INVALID"));
        internal.perform(post("/internal/document-versions/cleanup/claim").header("Authorization", "Bearer " + token).contentType("application/json").content("{}"))
                .andExpect(status().isOk());
        internal.perform(post("/internal/document-versions/cleanup/job/complete").header("Authorization", "Bearer " + token).contentType("application/json").content("{\"vectorsDeleted\":false}"))
                .andExpect(status().isBadRequest()); verify(cleanup, never()).completeVectors(any(), any());
    }
}
