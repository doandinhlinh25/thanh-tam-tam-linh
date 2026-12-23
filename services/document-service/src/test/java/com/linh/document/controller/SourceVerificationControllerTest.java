package com.linh.document.controller;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import com.linh.document.services.extraction.impl.CurrentSourceVerifier;
import java.util.List;
import org.bson.Document;
import org.junit.jupiter.api.*;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class SourceVerificationControllerTest {
    private static final String TOKEN = "test-only-chat-document-credential-32-chars";
    private CurrentSourceVerifier verifier;
    private MockMvc mvc;
    private Document request;
    @BeforeEach void setup() {
        verifier = mock(CurrentSourceVerifier.class);
        mvc = MockMvcBuilders.standaloneSetup(new SourceVerificationController(verifier, TOKEN)).build();
        request = new Document("requestId", "request-final").append("tenantId", "1".repeat(24))
                .append("courseId", "2".repeat(24)).append("actorUserId", "3".repeat(24)).append("action", "chat:ask")
                .append("sources", List.of(new Document("documentId", "doc-1").append("documentVersion", 1)
                        .append("evidenceId", "ev1_" + "a".repeat(64)).append("chunkId", "chunk-1")
                        .append("pageFrom", 1).append("pageTo", 1).append("indexVersion", "idx")
                        .append("textSha256", "a".repeat(64))));
    }
    private org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder call(String body) {
        return post(SourceVerificationController.PATH).contentType("application/json")
                .header("Authorization", "Bearer " + TOKEN).header("X-Actor-Delegation", "ad1_" + "A".repeat(43))
                .content(body);
    }
    @Test void requiresDistinctServiceCredentialAndOpaqueProof() throws Exception {
        mvc.perform(post(SourceVerificationController.PATH).contentType("application/json").content(request.toJson()))
                .andExpect(status().isUnauthorized()).andExpect(jsonPath("$.error.errorCode").value("SERVICE_CREDENTIAL_INVALID"));
        mvc.perform(call(request.toJson()).header("Authorization", "Bearer second"))
                .andExpect(status().isUnauthorized());
        mvc.perform(post(SourceVerificationController.PATH).contentType("application/json")
                .header("Authorization", "Bearer " + TOKEN).content(request.toJson()))
                .andExpect(status().isForbidden()).andExpect(header().string("Cache-Control", "no-store"));
        verifyNoInteractions(verifier);
    }
    @Test void rejectsUnknownDuplicateBooleanAndOversizedBodies() throws Exception {
        for (var body : List.of(request.toJson().replace("\"documentVersion\": 1", "\"documentVersion\": true"),
                request.toJson().replace("\"requestId\":", "\"extra\":true,\"requestId\":"),
                request.toJson().replace("\"requestId\":", "\"requestId\":\"duplicate\",\"requestId\":"),
                "x".repeat(33000), "null")) {
            mvc.perform(call(body)).andExpect(status().isBadRequest());
        }
        verifyNoInteractions(verifier);
    }
    @Test void exactVerifiedEnvelopeAndSanitizedDependencyFailure() throws Exception {
        when(verifier.verify(any(), anyString())).thenAnswer(invocation -> {
            CurrentSourceVerifier.Request value = invocation.getArgument(0);
            return new CurrentSourceVerifier.Result(value.requestId(), value.tenantId(), value.courseId(),
                    value.actorUserId(), value.action(), value.sources(), true);
        });
        mvc.perform(call(request.toJson())).andExpect(status().isOk())
                .andExpect(jsonPath("$.data.allowed").value(true)).andExpect(jsonPath("$.data.sources[0].documentVersion").value(1));
        doThrow(new IllegalStateException("private dependency body")).when(verifier).verify(any(), anyString());
        mvc.perform(call(request.toJson())).andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.error.errorCode").value("FINAL_AUTHORITY_UNAVAILABLE"));
    }
}
