package com.linh.document.controller;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.mockito.Mockito.doThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.linh.document.constants.DocumentContract;
import com.linh.document.exception.DocumentErrorHandler;
import com.linh.document.exception.DocumentException;
import com.linh.document.entity.Documents;
import com.linh.document.services.business.IUploadService;
import com.linh.document.services.authorization.AuthorizedUploader;
import com.linh.document.services.authorization.ICourseAuthorizationGateway;
import com.linh.document.services.authorization.UploadCourseAuthorizationInterceptor;
import com.linh.document.services.authorization.impl.HttpCourseAuthorizationGatewayImpl;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.Mock;
import org.mockito.MockitoAnnotations;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.http.HttpStatus;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class UploadHttpTest {
    private static final String COURSE_ID = "course-a";
    private static final String PATH = "/api/v1/courses/course-a/documents";
    private static final String COOKIE = "session=trusted";
    private static final String KEY = "upload-a";
    private static final String USER_ID = "user-a";
    private static final String TENANT_ID = "tenant-a";
    private static final String AUTHORIZATION_PATH = "/internal/authorization/course";
    private static final String SERVICE_TOKEN = "test-document-credential-at-least-32-characters";
    @Mock private ICourseAuthorizationGateway authorization;
    @Mock private IUploadService service;
    private MockMvc mvc;
    private HttpServer authorizationServer;
    private AtomicInteger authorizationCalls;
    private AtomicReference<String> authorizationResponse;
    private AtomicReference<String> receivedAuthorization;
    private AtomicReference<String> receivedCookie;

    @BeforeEach
    void setUp() {
        MockitoAnnotations.openMocks(this);
        UploadController controller = new UploadController(service);
        UploadCourseAuthorizationInterceptor interceptor = new UploadCourseAuthorizationInterceptor(authorization);
        mvc = MockMvcBuilders.standaloneSetup(controller).setControllerAdvice(new DocumentErrorHandler())
                .addInterceptors(interceptor).build();
    }

    @AfterEach
    void stopAuthorizationServer() {
        if (authorizationServer != null) {
            authorizationServer.stop(0);
        }
    }

    @Test
    void rejectsAnonymousUploadBeforeReadingPdf() throws Exception {
        when(authorization.authorize(eq(COURSE_ID), isNull())).thenThrow(new DocumentException(
                HttpStatus.UNAUTHORIZED, "DOCUMENT_UNAUTHENTICATED", "Chưa có phiên đăng nhập hợp lệ"));
        mvc.perform(multipart(PATH).file(pdf()).header(DocumentContract.IDEMPOTENCY_HEADER, KEY))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error.errorCode").value("DOCUMENT_UNAUTHENTICATED"));
        verify(authorization).authorize(eq(COURSE_ID), isNull());
        verify(service, never()).upload(any(), any(), any(), any(), any());
    }

    @Test
    void passesTrustedIdentityToUploadService() throws Exception {
        AuthorizedUploader uploader = new AuthorizedUploader(TENANT_ID, USER_ID);
        when(authorization.authorize(COURSE_ID, COOKIE)).thenReturn(uploader);
        when(service.upload(eq(COURSE_ID), eq(KEY), eq("lesson.pdf"), any(), eq(uploader)))
                .thenReturn(new Documents("document-a", TENANT_ID, COURSE_ID, USER_ID,
                        KEY, "lesson.pdf", pdf().getSize(), "checksum", "storage-key",
                        DocumentContract.COURSE_SCOPE, DocumentContract.QUEUED,
                        DocumentContract.INITIAL_DOCUMENT_VERSION, null, null, Instant.EPOCH, Instant.EPOCH));

        mvc.perform(multipart(PATH).file(pdf()).header(DocumentContract.IDEMPOTENCY_HEADER, KEY)
                        .header("Cookie", COOKIE).header("X-Tenant-Id", "attacker-tenant"))
                .andExpect(status().isAccepted())
                .andExpect(jsonPath("$.data.tenantId").value(TENANT_ID));
        verify(service).upload(eq(COURSE_ID), eq(KEY), eq("lesson.pdf"), any(), eq(uploader));
    }

    @Test
    void rejectsForbiddenUploadBeforeCallingService() throws Exception {
        doThrow(new DocumentException(HttpStatus.FORBIDDEN, "DOCUMENT_ACCESS_DENIED", "Denied"))
                .when(authorization).authorize(COURSE_ID, COOKIE);
        mvc.perform(multipart(PATH).file(pdf()).header(DocumentContract.IDEMPOTENCY_HEADER, KEY)
                        .header("Cookie", COOKIE)).andExpect(status().isForbidden());
        verify(service, never()).upload(any(), any(), any(), any(), any());
    }

    @Test
    void rejectsMissingKeyAndInvalidPdfWithoutCallingService() throws Exception {
        when(authorization.authorize(COURSE_ID, COOKIE)).thenReturn(new AuthorizedUploader(TENANT_ID, USER_ID));
        mvc.perform(multipart(PATH).file(pdf()).header("Cookie", COOKIE)).andExpect(status().isBadRequest());
        MockMultipartFile invalid = new MockMultipartFile(DocumentContract.FILE_FIELD, "lesson.pdf",
                DocumentContract.PDF_MIME, "not a pdf".getBytes(StandardCharsets.US_ASCII));
        mvc.perform(multipart(PATH).file(invalid).header("Cookie", COOKIE)
                        .header(DocumentContract.IDEMPOTENCY_HEADER, KEY)).andExpect(status().isUnsupportedMediaType());
        verify(service, never()).upload(any(), any(), any(), any(), any());
    }

    @Test
    void exposesIdempotencyConflictAs409() throws Exception {
        AuthorizedUploader uploader = new AuthorizedUploader(TENANT_ID, USER_ID);
        when(authorization.authorize(COURSE_ID, COOKIE)).thenReturn(uploader);
        when(service.upload(eq(COURSE_ID), eq(KEY), any(), any(), eq(uploader)))
                .thenThrow(new DocumentException(HttpStatus.CONFLICT, "DOCUMENT_IDEMPOTENCY_CONFLICT", "Conflict"));
        mvc.perform(multipart(PATH).file(pdf()).header("Cookie", COOKIE)
                        .header(DocumentContract.IDEMPOTENCY_HEADER, KEY))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error.errorCode").value("DOCUMENT_IDEMPOTENCY_CONFLICT"));
    }

    @Test
    void actualTenantHttpAuthorizationDenialHasNoUploadSideEffects() throws Exception {
        configureHttpAuthorization("{\"successful\":true,\"data\":{\"allowed\":false}}");

        mvc.perform(multipart(PATH).file(pdf()).header(DocumentContract.IDEMPOTENCY_HEADER, KEY)
                        .header("Cookie", COOKIE).header("X-Tenant-Id", "attacker-tenant"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.errorCode").value("DOCUMENT_ACCESS_DENIED"));

        assertEquals(1, authorizationCalls.get());
        assertEquals("Bearer " + SERVICE_TOKEN, receivedAuthorization.get());
        assertEquals(COOKIE, receivedCookie.get());
        verify(service, never()).upload(any(), any(), any(), any(), any());
    }

    @Test
    void actualTenantHttpAuthorizationRejectsAnonymousBeforeRemoteCall() throws Exception {
        configureHttpAuthorization("{\"successful\":true,\"data\":{\"allowed\":true,\"tenantId\":\"tenant-a\",\"userId\":\"user-a\"}}");

        mvc.perform(multipart(PATH).file(pdf()).header(DocumentContract.IDEMPOTENCY_HEADER, KEY))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error.errorCode").value("DOCUMENT_UNAUTHENTICATED"));

        assertEquals(0, authorizationCalls.get());
        verify(service, never()).upload(any(), any(), any(), any(), any());
    }

    @Test
    void actualTenantHttpAuthorizationSuppliesTrustedIdentityToUpload() throws Exception {
        configureHttpAuthorization("{\"successful\":true,\"data\":{\"allowed\":true,\"tenantId\":\"trusted-tenant\",\"userId\":\"trusted-user\"}}");
        AuthorizedUploader uploader = new AuthorizedUploader("trusted-tenant", "trusted-user");
        when(service.upload(eq(COURSE_ID), eq(KEY), eq("lesson.pdf"), any(), eq(uploader)))
                .thenReturn(new Documents("document-trusted", "trusted-tenant", COURSE_ID, "trusted-user",
                        KEY, "lesson.pdf", pdf().getSize(), "checksum", "storage-key", DocumentContract.COURSE_SCOPE,
                        DocumentContract.QUEUED, DocumentContract.INITIAL_DOCUMENT_VERSION, null, null,
                        Instant.EPOCH, Instant.EPOCH));

        mvc.perform(multipart(PATH).file(pdf()).header(DocumentContract.IDEMPOTENCY_HEADER, KEY)
                        .header("Cookie", COOKIE).header("X-Tenant-Id", "attacker-tenant"))
                .andExpect(status().isAccepted())
                .andExpect(jsonPath("$.data.tenantId").value("trusted-tenant"));

        assertEquals(1, authorizationCalls.get());
        assertEquals(COOKIE, receivedCookie.get());
        verify(service).upload(eq(COURSE_ID), eq(KEY), eq("lesson.pdf"), any(), eq(uploader));
    }

    private void configureHttpAuthorization(String response) throws IOException {
        authorizationCalls = new AtomicInteger();
        authorizationResponse = new AtomicReference<>(response);
        receivedAuthorization = new AtomicReference<>();
        receivedCookie = new AtomicReference<>();
        authorizationServer = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        authorizationServer.createContext(AUTHORIZATION_PATH, exchange -> {
            authorizationCalls.incrementAndGet();
            receivedAuthorization.set(exchange.getRequestHeaders().getFirst("Authorization"));
            receivedCookie.set(exchange.getRequestHeaders().getFirst("Cookie"));
            exchange.getRequestBody().readAllBytes();
            byte[] body = authorizationResponse.get().getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(200, body.length);
            try (var output = exchange.getResponseBody()) {
                output.write(body);
            }
        });
        authorizationServer.start();
        ICourseAuthorizationGateway httpGateway = new HttpCourseAuthorizationGatewayImpl(
                "http://127.0.0.1:" + authorizationServer.getAddress().getPort() + AUTHORIZATION_PATH,
                SERVICE_TOKEN, 1000, new ObjectMapper());
        UploadCourseAuthorizationInterceptor interceptor = new UploadCourseAuthorizationInterceptor(httpGateway);
        mvc = MockMvcBuilders.standaloneSetup(new UploadController(service)).setControllerAdvice(new DocumentErrorHandler())
                .addInterceptors(interceptor).build();
    }

    private MockMultipartFile pdf() {
        return new MockMultipartFile(DocumentContract.FILE_FIELD, "lesson.pdf", DocumentContract.PDF_MIME,
                "%PDF-1.7\ncontent".getBytes(StandardCharsets.US_ASCII));
    }
}
