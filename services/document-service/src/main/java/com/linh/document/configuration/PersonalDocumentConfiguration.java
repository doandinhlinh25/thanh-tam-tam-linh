package com.linh.document.configuration;

import com.linh.document.services.authorization.PersonalDocumentAuthorizationGateway;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.*;
import org.springframework.web.servlet.HandlerInterceptor;

/** Authenticate headers before resolving lazy multipart data; applies only to the private library. */
@Configuration
@ConditionalOnProperty(name = "document.personal.enabled", havingValue = "true")
public class PersonalDocumentConfiguration implements WebMvcConfigurer {
    private final PersonalDocumentAuthorizationGateway authorization;
    private final String[] origins;
    public PersonalDocumentConfiguration(PersonalDocumentAuthorizationGateway authorization,
            @Value("${document.operations.allowed-origins:}") String origins,
            @Value("${document.personal.worker-ready:false}") boolean workerReady,
            @Value("${document.personal.worker-token:}") String workerToken,
            @Value("${document.authorization.token:}") String serviceToken,
            @Value("${document.operations.worker-token:}") String courseWorkerToken) {
        authorization.validateConfiguration();
        if (workerReady && (workerToken.length() < 32 || workerToken.equals(serviceToken) || workerToken.equals(courseWorkerToken)))
            throw new IllegalArgumentException("Private worker requires a distinct dedicated credential");
        this.authorization = authorization;
        this.origins = java.util.Arrays.stream(origins.split(",")).map(String::strip).filter(s -> !s.isEmpty() && !s.equals("*")).toArray(String[]::new);
    }
    @Override public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(new HandlerInterceptor() {
            @Override public boolean preHandle(jakarta.servlet.http.HttpServletRequest request, jakarta.servlet.http.HttpServletResponse response, Object handler) {
                if (!"OPTIONS".equals(request.getMethod())) request.setAttribute("personalActor", authorization.authorize(request, null));
                return true;
            }
        }).addPathPatterns("/api/v1/personal-documents", "/api/v1/personal-documents/**");
    }
    @Override public void addCorsMappings(CorsRegistry registry) {
        for (String path : new String[]{"/api/v1/personal-documents", "/api/v1/personal-documents/**"})
            registry.addMapping(path).allowedOrigins(origins).allowCredentials(true).allowedMethods("GET", "POST", "DELETE", "OPTIONS")
                .allowedHeaders("Content-Type", "X-Tenant-Id", "X-CSRF-Token", "Idempotency-Key").exposedHeaders("Content-Disposition");
    }
}
