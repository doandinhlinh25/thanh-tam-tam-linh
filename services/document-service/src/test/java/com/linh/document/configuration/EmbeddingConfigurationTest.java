package com.linh.document.configuration;

import static org.assertj.core.api.Assertions.assertThat;

import com.linh.document.services.extraction.impl.VersionedEmbeddingWorker;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;

class EmbeddingConfigurationTest {
    private final ApplicationContextRunner runner = new ApplicationContextRunner()
            .withUserConfiguration(EmbeddingConfiguration.class);

    @Test void bindsPinnedIndexToRevisionAndDimension() {
        var config = new EmbeddingConfiguration();
        String model = "Qwen/Qwen3-Embedding-0.6B";
        String revision = "97b0c614be4d77ee51c0cef4e5f07c00f9eb65b3";
        String index = "qwen3e-0.6b-1024-v1";
        assertThat(config.embeddingProfile(model, revision, index, 1024, 8).dimension()).isEqualTo(1024);
        org.junit.jupiter.api.Assertions.assertThrows(IllegalArgumentException.class,
                () -> config.embeddingProfile(model, revision, index, 512, 8));
        org.junit.jupiter.api.Assertions.assertThrows(IllegalArgumentException.class,
                () -> config.embeddingProfile(model, "main", index, 1024, 8));
    }

    @Test void disabledByDefault() {
        runner.run(context -> assertThat(context).hasNotFailed().doesNotHaveBean(VersionedEmbeddingWorker.class));
    }

    @Test void refusesUnversionedDeployment() {
        runner.withPropertyValues("document.embedding.enabled=true", "document.embedding.model=demo",
                "document.embedding.revision=unversioned-alias", "document.embedding.index-version=i1",
                "document.embedding.dimension=2", "document.embedding.batch-size=8",
                "document.embedding.local-port=8085", "document.embedding.timeout-ms=1000")
                .run(context -> assertThat(context).hasFailed().getFailure()
                        .hasRootCauseInstanceOf(IllegalArgumentException.class));
    }
}
