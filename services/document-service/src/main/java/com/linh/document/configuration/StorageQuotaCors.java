package com.linh.document.configuration;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.*;

@Configuration
@ConditionalOnProperty(name = "document.storage.enabled", havingValue = "true")
public class StorageQuotaCors implements WebMvcConfigurer {
    private final String[] origins;
    public StorageQuotaCors(@Value("${document.operations.allowed-origins:}") String origins,
            @Value("${document.storage.tenant-url:}") String tenantUrl) {
        var uri = java.net.URI.create(tenantUrl);
        if (!java.util.Set.of("http", "https").contains(uri.getScheme()) || uri.getHost() == null || uri.getUserInfo() != null ||
                uri.getRawQuery() != null || uri.getRawFragment() != null || !(uri.getPath().isEmpty() || uri.getPath().equals("/")))
            throw new IllegalArgumentException("Storage quota requires an absolute Tenant service origin");
        this.origins = java.util.Arrays.stream(origins.split(",")).map(String::strip).filter(s -> !s.isEmpty() && !s.equals("*")).toArray(String[]::new);
    }
    @Override public void addCorsMappings(CorsRegistry registry) {
        registry.addMapping("/api/v1/tenants/*/storage").allowedOrigins(origins).allowCredentials(true)
                .allowedMethods("GET", "OPTIONS").allowedHeaders("X-Tenant-Id");
    }
}
