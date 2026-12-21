package com.linh.document.configuration;

import com.linh.document.services.embedding.EmbeddingProfile;
import com.linh.document.services.embedding.OpenAiEmbeddingProvider;
import com.linh.document.services.extraction.impl.CommittedChunkReader;
import com.linh.document.services.extraction.impl.VersionedEmbeddingWorker;
import com.linh.document.services.extraction.impl.VersionedVectorStore;
import java.time.Duration;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.mongodb.core.MongoTemplate;

/** Opt-in staging only. Requires D04 and an explicitly pinned local deployment. */
@Configuration(proxyBeanMethods = false)
@ConditionalOnProperty(name = "document.embedding.enabled", havingValue = "true")
public class EmbeddingConfiguration {
    @Bean
    EmbeddingProfile embeddingProfile(@Value("${document.embedding.model}") String model,
            @Value("${document.embedding.revision}") String revision,
            @Value("${document.embedding.index-version}") String index,
            @Value("${document.embedding.dimension}") int dimension,
            @Value("${document.embedding.batch-size}") int batch) {
        boolean qwen = EmbeddingProfile.QWEN_MODEL.equals(model);
        boolean reservedIndex = EmbeddingProfile.QWEN_INDEX.equals(index);
        if (qwen != reservedIndex || (qwen && (dimension != EmbeddingProfile.QWEN_DIMENSION
                || !EmbeddingProfile.QWEN_REVISION.equals(revision)))) {
            throw new IllegalArgumentException("Incompatible Qwen index profile");
        }
        return new EmbeddingProfile(model, revision, index, dimension, batch);
    }

    @Bean(destroyMethod = "close")
    OpenAiEmbeddingProvider embeddingProvider(@Value("${document.embedding.local-port}") int port,
            @Value("${document.embedding.timeout-ms}") int timeout) {
        return new OpenAiEmbeddingProvider(port, Duration.ofMillis(timeout));
    }

    @Bean
    VersionedEmbeddingWorker embeddingWorker(CommittedChunkReader reader, MongoTemplate mongo,
            OpenAiEmbeddingProvider provider, EmbeddingProfile profile) {
        var store = new VersionedVectorStore(mongo);
        store.initializeIndexes();
        return new VersionedEmbeddingWorker(reader, store, provider, profile);
    }
}
