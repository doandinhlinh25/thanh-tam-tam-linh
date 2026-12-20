package com.linh.document.controller;

import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import com.linh.document.services.storage.*;
import com.linh.document.exception.DocumentErrorHandler;
import com.linh.document.exception.DocumentException;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class StorageQuotaHttpTest {
    @Test void currentAdminScopeAndTenantSelectorAreRequiredWithoutLeakingFileMetadata() throws Exception {
        String tenant = "a".repeat(24), actor = "b".repeat(24);
        var quota = mock(StorageQuotaService.class); var policy = mock(StoragePolicyGateway.class);
        when(policy.authorize(tenant, "tokenAdmin=fixture")).thenReturn(actor);
        when(quota.summary(tenant)).thenReturn(Map.of("tenantId", tenant, "usedBytes", 60L, "reservedBytes", 40L));
        var mvc = MockMvcBuilders.standaloneSetup(new StorageQuotaController(quota, policy)).setControllerAdvice(new DocumentErrorHandler()).build();
        String path = "/api/v1/tenants/" + tenant + "/storage";
        mvc.perform(get(path).header("X-Tenant-Id", tenant).header("Cookie", "tokenAdmin=fixture"))
                .andExpect(status().isOk()).andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(jsonPath("$.data.usedBytes").value(60)).andExpect(jsonPath("$.data.files").doesNotExist());
        mvc.perform(get(path).header("X-Tenant-Id", "f".repeat(24)).header("Cookie", "tokenAdmin=fixture")).andExpect(status().isBadRequest());
        mvc.perform(get(path).header("X-Tenant-Id", tenant)).andExpect(status().isUnauthorized());
        when(policy.authorize(tenant, "tokenAdmin=fixture")).thenReturn(actor)
                .thenThrow(new DocumentException(HttpStatus.FORBIDDEN, "ACCESS_DENIED", "revoked"));
        mvc.perform(get(path).header("X-Tenant-Id", tenant).header("Cookie", "tokenAdmin=fixture")).andExpect(status().isForbidden());
    }
}
