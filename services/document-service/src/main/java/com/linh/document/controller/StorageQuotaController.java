package com.linh.document.controller;

import com.linh.document.dto.response.ApiResponse;
import com.linh.document.exception.DocumentException;
import com.linh.document.services.storage.StoragePolicyGateway;
import com.linh.document.services.storage.StorageQuotaService;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;

@RestController
@ConditionalOnProperty(name = "document.storage.enabled", havingValue = "true")
public class StorageQuotaController {
    private final StorageQuotaService storage;
    private final StoragePolicyGateway policy;
    public StorageQuotaController(StorageQuotaService storage, StoragePolicyGateway policy) { this.storage = storage; this.policy = policy; }
    @GetMapping("/api/v1/tenants/{tenantId}/storage")
    public ResponseEntity<?> summary(@PathVariable String tenantId, HttpServletRequest request) {
        var selectors = java.util.Collections.list(request.getHeaders("X-Tenant-Id"));
        if (!tenantId.matches("[a-f0-9]{24}") || !selectors.equals(java.util.List.of(tenantId)) || !request.getParameterMap().isEmpty())
            throw new DocumentException(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Selected tenant phải khớp đường dẫn");
        var cookies = java.util.Collections.list(request.getHeaders("Cookie"));
        if (cookies.size() != 1 || java.util.Arrays.stream(cookies.get(0).split(";"))
                .map(String::strip).filter(value -> value.startsWith("tokenAdmin=") && value.length() > "tokenAdmin=".length()).count() != 1 ||
                java.util.Arrays.stream(cookies.get(0).split(";")).map(String::strip).filter(value -> value.startsWith("tokenAdmin=")).count() != 1)
            throw new DocumentException(HttpStatus.UNAUTHORIZED, "SESSION_INVALID", "Cần một phiên đăng nhập hợp lệ");
        String actor = policy.authorize(tenantId, cookies.get(0));
        var data = storage.summary(tenantId);
        if (!actor.equals(policy.authorize(tenantId, cookies.get(0))))
            throw new DocumentException(HttpStatus.FORBIDDEN, "ACCESS_DENIED", "Quyền đã thay đổi");
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(ApiResponse.success(data));
    }
}
