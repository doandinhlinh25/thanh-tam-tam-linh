package com.linh.document.configuration;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.*;

/** CORS for public Document operations only; mutation authorization remains in Tenant. */
@Configuration
@ConditionalOnProperty(name = "document.operations.enabled", havingValue = "true")
public class DocumentOperationsCors implements WebMvcConfigurer {
    private final String[] origins;
    public DocumentOperationsCors(@Value("${document.operations.allowed-origins:}") String origins) {
        this.origins = java.util.Arrays.stream(origins.split(",")).map(String::trim).filter(value -> !value.isEmpty() && !value.equals("*")).toArray(String[]::new);
    }
    @Override public void addCorsMappings(CorsRegistry registry) {
        registry.addMapping("/api/v1/courses/*/documents/*").allowedOrigins(origins).allowCredentials(true)
                .allowedMethods("GET", "HEAD", "DELETE", "OPTIONS")
                .allowedHeaders("Content-Type", "X-Tenant-Id", "X-CSRF-Token", "Idempotency-Key");
        for (String path : new String[]{"/api/v1/tenants/*/documents", "/api/v1/courses/*/documents", "/api/v1/courses/*/documents/**"})
            registry.addMapping(path).allowedOrigins(origins).allowCredentials(true).allowedMethods("GET", "HEAD", "POST", "OPTIONS")
                    .allowedHeaders("Content-Type", "X-Tenant-Id", "X-CSRF-Token", "Idempotency-Key");
    }
}
