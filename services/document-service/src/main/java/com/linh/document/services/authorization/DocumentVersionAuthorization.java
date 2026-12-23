package com.linh.document.services.authorization;

import static com.linh.document.services.business.DocumentOperationsService.error;
import com.fasterxml.jackson.databind.JsonNode;
import com.linh.document.services.business.DocumentVersionService;
import jakarta.servlet.http.*;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.*;
import org.springframework.web.servlet.config.annotation.*;

/** Runs before multipart/body resolution; every version endpoint requires browser identity. */
@Component
public class DocumentVersionAuthorization implements HandlerInterceptor, WebMvcConfigurer {
    public static final String ATTRIBUTE = "verifiedDocumentVersionScope";
    private final ReportingAuthorizationGateway gateway;
    private final DocumentVersionService versions;
    public DocumentVersionAuthorization(ReportingAuthorizationGateway gateway, DocumentVersionService versions) { this.gateway = gateway; this.versions = versions; }
    @Override public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(this).addPathPatterns("/api/v1/courses/*/documents/*/versions", "/api/v1/courses/*/documents/*/versions/**");
    }
    public static String action(HttpServletRequest request) {
        return "GET".equals(request.getMethod()) ? "document:read" : request.getRequestURI().endsWith("/purge") ? "document:delete" : "document:upload";
    }
    @Override public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
        if ("OPTIONS".equals(request.getMethod())) return true;
        if (!Set.of("GET", "POST").contains(request.getMethod())) throw error(HttpStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "Method không hỗ trợ");
        versions.requireEnabled("POST".equals(request.getMethod()) && !request.getRequestURI().endsWith("/purge"));
        requireBrowser(request, "POST".equals(request.getMethod()));
        Map<?, ?> variables = (Map<?, ?>) request.getAttribute(HandlerMapping.URI_TEMPLATE_VARIABLES_ATTRIBUTE);
        JsonNode scope = gateway.authorizeAction(request, request.getHeader("x-tenant-id"), (String) variables.get("courseId"), action(request));
        if (!action(request).equals(scope.path("action").asText())) throw error(HttpStatus.SERVICE_UNAVAILABLE, "DEPENDENCY_UNAVAILABLE", "Scope action không khớp");
        request.setAttribute(ATTRIBUTE, scope); response.setHeader("Cache-Control", "no-store"); return true;
    }

    /** Validate browser identity before calling Tenant for scoped document operations. */
    public static void requireBrowser(HttpServletRequest request, boolean requireCsrf) {
        requireBrowser(request, requireCsrf, requireCsrf);
    }

    /** Same-origin GET may omit Origin while still carrying the CSRF token. */
    public static void requireBrowser(HttpServletRequest request, boolean requireCsrf, boolean requireOrigin) {
        for (String header : List.of("x-tenant-id", "cookie")) if (Collections.list(request.getHeaders(header)).size() != 1)
            throw error("cookie".equals(header) ? HttpStatus.UNAUTHORIZED : HttpStatus.BAD_REQUEST, "cookie".equals(header) ? "SESSION_INVALID" : "VALIDATION_FAILED", "Header thiếu hoặc trùng");
        if (request.getHeader("x-actor-delegation") != null) throw error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Cần browser session");
        var cookies = Arrays.stream(request.getHeader("cookie").split(";")).map(String::trim).filter(value -> value.startsWith("tokenAdmin=")).toList();
        if (cookies.size() != 1 || !cookies.get(0).matches("tokenAdmin=[A-Za-z0-9._~-]{1,4096}")) throw error(HttpStatus.UNAUTHORIZED, "SESSION_INVALID", "Cần tokenAdmin duy nhất");
        if (requireCsrf) for (String header : requireOrigin ? List.of("origin", "x-csrf-token") : List.of("x-csrf-token")) {
            if (Collections.list(request.getHeaders(header)).size() != 1 || request.getHeader(header).isBlank())
                throw error(HttpStatus.FORBIDDEN, "CSRF_INVALID", "Cần Origin và CSRF token duy nhất");
        }
    }
}
