package com.linh.document.configuration;

import static org.assertj.core.api.Assertions.assertThat;

import com.linh.document.services.extraction.impl.VersionedEmbeddingWorker;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;

class EmbeddingConfigurationTest {
    private final ApplicationContextRunner runner = new ApplicationContextRunner()
            .withUserConfiguration(EmbeddingConfiguration.class);

    @Test void bindsProfileAndDimensionsRequestFlag() {
        var config = new EmbeddingConfiguration();
        String model = "Qwen/Qwen3-Embedding-0.6B";
        String revision = "97b0c614be4d77ee51c0cef4e5f07c00f9eb65b3";
        var nativeWidth = config.embeddingProfile(model, revision, "qwen3e-0.6b-1024-v1", 1024, 1, false);
        assertThat(nativeWidth.dimension()).isEqualTo(1024);
        assertThat(nativeWidth.requestDimensions()).isFalse();
        var reduced = config.embeddingProfile(model, revision, "qwen3e-0.6b-512-v1", 512, 1, true);
        assertThat(reduced.dimension()).isEqualTo(512);
        assertThat(reduced.requestDimensions()).isTrue();
    }

    @Test void requestsDimensionsByDefault() throws java.io.IOException {
        var properties = new java.util.Properties();
        try (var in = getClass().getResourceAsStream("/application.properties")) { properties.load(in); }
        assertThat(properties.getProperty("document.embedding.request-dimensions"))
                .isEqualTo("${DOCUMENT_EMBEDDING_REQUEST_DIMENSIONS:true}");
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
