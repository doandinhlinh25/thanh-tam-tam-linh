package com.linh.document.services.chunking;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;

/** Đối chiếu số token với fixture sinh bởi OpenAI tiktoken. */
class TokenizerGoldenTest {
    @Test
    void matchesOpenAiOrdinaryEncoding() throws IOException {
        try (var input = getClass().getResourceAsStream("/chunking/cl100k-golden.json")) {
            assertNotNull(input);
            var fixture = new ObjectMapper().readTree(input);
            var tokenizer = new Cl100kTokenizer();
            for (var sample : fixture.get("samples")) {
                assertEquals(sample.get("count").asInt(), tokenizer.count(sample.get("text").asText()),
                        sample.get("text").asText());
            }
        }
    }
}
