package com.linh.document.controller;

import static com.linh.document.services.business.DocumentOperationsService.error;

import com.linh.document.dto.response.ApiResponse;
import com.linh.document.services.authorization.DocumentVersionAuthorization;
import com.linh.document.services.authorization.ReportingAuthorizationGateway;
import com.linh.document.services.business.CourseDocumentDeletion;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

/** Tenant authorizes document:delete on both acceptance and progress, including archived courses. */
@RestController
@RequestMapping("/api/v1/courses/{courseId}/documents/{documentId}")
@ConditionalOnProperty(name = "document.course-deletion.enabled", havingValue = "true")
public class CourseDocumentDeletionController {
    private final CourseDocumentDeletion deletion;
    private final ReportingAuthorizationGateway authorization;

    public CourseDocumentDeletionController(CourseDocumentDeletion deletion, ReportingAuthorizationGateway authorization) {
        this.deletion = deletion;
        this.authorization = authorization;
    }

    private String authorize(HttpServletRequest request, String course, String id, boolean requireCsrf) {
        DocumentVersionAuthorization.requireBrowser(request, true, requireCsrf);
        String tenant = request.getHeader("x-tenant-id");
        if (!tenant.matches("[a-f0-9]{24}") || !course.matches("[a-f0-9]{24}")
                || !id.matches("[A-Za-z0-9_-]{1,128}") || request.getQueryString() != null
                || request.getContentLengthLong() > 0 || request.getHeader("Transfer-Encoding") != null)
            throw error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Yêu cầu xóa không hợp lệ");
        var scope = authorization.authorizeAction(request, tenant, course, "document:delete");
        if (!"document:delete".equals(scope.path("action").asText()))
            throw error(HttpStatus.SERVICE_UNAVAILABLE, "DEPENDENCY_UNAVAILABLE", "Scope action không khớp");
        return scope.path("actorId").asText();
    }

    @DeleteMapping
    public ResponseEntity<?> delete(@PathVariable String courseId, @PathVariable String documentId,
            HttpServletRequest request) {
        String actor = authorize(request, courseId, documentId, true);
        var result = deletion.accept(request.getHeader("x-tenant-id"), courseId, documentId, actor);
        return ResponseEntity.status("DELETED".equals(result.get("status")) ? HttpStatus.OK : HttpStatus.ACCEPTED)
                .cacheControl(CacheControl.noStore()).body(ApiResponse.success(result));
    }

    @GetMapping("/deletion")
    public ResponseEntity<?> progress(@PathVariable String courseId, @PathVariable String documentId,
            HttpServletRequest request) {
        authorize(request, courseId, documentId, false);
        var result = deletion.progress(request.getHeader("x-tenant-id"), courseId, documentId);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(ApiResponse.success(result));
    }
}
