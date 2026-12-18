package com.linh.document.configuration;

import com.linh.document.services.chunking.ChunkingService;
import java.io.IOException;
import java.util.Properties;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import static org.junit.jupiter.api.Assertions.*;

/** Kiểm tra cấu hình chunking không tự bật hoặc tự chọn giới hạn. */
class ChunkingServiceConfigurationTest {
    private final ApplicationContextRunner context = new ApplicationContextRunner()
            .withUserConfiguration(ChunkingServiceConfiguration.class);

    @Test
    void disabledByDefault() {
        context.run(application -> assertFalse(application.containsBean("chunkingService")));
    }

    @Test
    void recordsApprovedModelConfiguration() throws IOException {
        Properties properties = new Properties();
        try (var input = getClass().getResourceAsStream("/application.properties")) {
            assertNotNull(input);
            properties.load(input);
        }
        assertEquals("text-embedding-3-small", properties.getProperty("document.chunking.model-id"));
        assertEquals("unversioned-alias", properties.getProperty("document.chunking.model-revision"));
        assertEquals("cl100k_base", properties.getProperty("document.chunking.tokenizer-version"));
        assertEquals("8191", properties.getProperty("document.chunking.max-input-tokens"));
        assertEquals("512", properties.getProperty("document.chunking.max-tokens"));
        assertEquals("64", properties.getProperty("document.chunking.overlap-tokens"));
        assertEquals("", properties.getProperty("document.chunking.prefix"));
        assertEquals("0", properties.getProperty("document.chunking.special-token-overhead"));
    }

    @Test
    void requiresExplicitValidSettings() {
        context.withPropertyValues("document.chunking.enabled=true")
                .run(application -> assertNotNull(application.getStartupFailure()));
        context.withPropertyValues("document.chunking.enabled=true",
                "document.chunking.model-id=text-embedding-3-small",
                "document.chunking.model-revision=unversioned-alias",
                "document.chunking.tokenizer-version=cl100k_base",
                "document.chunking.max-input-tokens=8191",
                "document.chunking.special-token-overhead=0", "document.chunking.prefix=",
                "document.chunking.max-tokens=512", "document.chunking.overlap-tokens=64")
                .run(application -> assertNotNull(application.getBean(ChunkingService.class)));
        context.withPropertyValues("document.chunking.enabled=true",
                "document.chunking.model-id=unsupported",
                "document.chunking.model-revision=revision",
                "document.chunking.tokenizer-version=cl100k_base",
                "document.chunking.max-input-tokens=64",
                "document.chunking.special-token-overhead=0", "document.chunking.prefix=",
                "document.chunking.max-tokens=12", "document.chunking.overlap-tokens=2")
                .run(application -> assertNotNull(application.getStartupFailure()));
    }

    @Test
    void rejectsInputLimitAboveModelCeiling() {
        context.withPropertyValues("document.chunking.enabled=true",
                "document.chunking.model-id=text-embedding-3-small",
                "document.chunking.model-revision=unversioned-alias",
                "document.chunking.tokenizer-version=cl100k_base",
                "document.chunking.max-input-tokens=8192",
                "document.chunking.special-token-overhead=0", "document.chunking.prefix=",
                "document.chunking.max-tokens=512", "document.chunking.overlap-tokens=64")
                .run(application -> assertNotNull(application.getStartupFailure()));
    }

    @Test
    void rejectsUnverifiedRevision() {
        context.withPropertyValues("document.chunking.enabled=true",
                "document.chunking.model-id=text-embedding-3-small",
                "document.chunking.model-revision=unverified-revision",
                "document.chunking.tokenizer-version=cl100k_base",
                "document.chunking.max-input-tokens=8191",
                "document.chunking.special-token-overhead=0", "document.chunking.prefix=",
                "document.chunking.max-tokens=512", "document.chunking.overlap-tokens=64")
                .run(application -> assertNotNull(application.getStartupFailure()));
    }
}
