package com.linh.document.configuration;

import static org.assertj.core.api.Assertions.assertThat;

import com.linh.document.services.extraction.impl.VersionedEmbeddingWorker;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;

class EmbeddingConfigurationTest {
    private final ApplicationContextRunner runner = new ApplicationContextRunner()
            .withUserConfiguration(EmbeddingConfiguration.class);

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
