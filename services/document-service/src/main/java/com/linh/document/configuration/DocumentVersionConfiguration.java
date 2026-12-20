package com.linh.document.configuration;

import jakarta.annotation.PostConstruct;
import java.util.*;
import org.bson.Document;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.context.annotation.Configuration;

/** Enabling versioning requires an explicit additive migration; application startup never rewrites history. */
@Configuration
public class DocumentVersionConfiguration {
    private final MongoTemplate mongo;
    private final boolean enabled;
    public DocumentVersionConfiguration(MongoTemplate mongo, @Value("${document.versions.enabled:false}") boolean versions,
            @Value("${document.versions.cleanup-enabled:false}") boolean cleanup,
            @Value("${document.versions.vector-cleanup-ready:false}") boolean vectorReady,
            @Value("${document.versions.cleanup-token:}") String token,
            @Value("${document.authorization.token:}") String serviceToken,
            @Value("${document.operations.worker-token:}") String workerToken,
            @Value("${document.personal.worker-token:}") String personalToken) {
        this.mongo = mongo; this.enabled = versions || cleanup;
        if (vectorReady && (!cleanup || token.length() < 32 || token.equals(serviceToken) || token.equals(workerToken) || token.equals(personalToken)))
            throw new IllegalArgumentException("Version vector cleanup requires a dedicated credential and enabled cleanup");
    }
    @PostConstruct public void verifyIndexes() {
        if (!enabled) return;
        verify("document_versions", "version_history", new Document("tenantId", 1).append("courseId", 1).append("documentId", 1).append("documentVersion", -1), true);
        verify("document_version_cleanup", "version_cleanup_dispatch", new Document("state", 1).append("nextAt", 1).append("claimUntil", 1), false);
        verify("document_version_cleanup", "version_cleanup_vector", new Document("kind", 1).append("state", 1).append("vectorLeaseUntil", 1), false);
    }
    private void verify(String collection, String name, Document keys, boolean unique) {
        var indexes = mongo.getCollection(collection).listIndexes().into(new ArrayList<>());
        var found = indexes.stream().filter(item -> name.equals(item.getString("name"))).findFirst().orElseThrow(() -> new IllegalStateException("Run Document version index migration before enabling"));
        var collation = found.get("collation", Document.class);
        if (!keys.toJson().equals(found.get("key", Document.class).toJson()) || unique != Boolean.TRUE.equals(found.getBoolean("unique")) || Boolean.TRUE.equals(found.getBoolean("sparse"))
                || Boolean.TRUE.equals(found.getBoolean("hidden")) || found.containsKey("partialFilterExpression") || found.containsKey("expireAfterSeconds")
                || collation != null && !"simple".equals(collation.getString("locale"))) throw new IllegalStateException("Incompatible Document version index");
    }
}
