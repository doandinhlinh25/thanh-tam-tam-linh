package com.linh.document.services.chunking;

import com.linh.document.services.extraction.ExtractedPage;
import java.text.Normalizer;
import java.util.List;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class ChunkingServiceTest {
    private final ChunkTokenizer tokenizer = new Cl100kTokenizer();
    private final ChunkingConfiguration config = new ChunkingConfiguration(
            "test-model", "revision-1", "cl100k_base", 64, 2, "passage: ", 12, 2);
    private final ChunkingService service = new ChunkingService(config, tokenizer);
    private final ChunkSource source = new ChunkSource("tenant", "course", "document", 1);

    @Test
    void countsRealBpeAndPreservesUnicode() {
        assertEquals(2, tokenizer.count("hello world"));
        String text = "Tiếng Việt English 中文 😀 ∑ x² + y";
        var decomposed = Normalizer.normalize(text, Normalizer.Form.NFD);
        var unicodeService = new ChunkingService(new ChunkingConfiguration(
                "test-model", "revision-1", "cl100k_base", 128, 2, "passage: ", 96, 2), tokenizer);
        for (String value : List.of(text, decomposed)) {
            var chunks = unicodeService.chunk(source, List.of(new ExtractedPage(1, value)));
            assertEquals(value, chunks.getFirst().text());
            assertTrue(chunks.stream().allMatch(chunk -> tokenizer.count(config.prefix() + chunk.text())
                    + config.specialTokenOverhead() <= config.maxInputTokens()));
        }
    }

    @Test
    void preservesPageMappingAndStableScopedIdentity() {
        var pages = List.of(new ExtractedPage(1, "one two three four five six seven"),
                new ExtractedPage(2, ""), new ExtractedPage(3, "eight nine ten eleven twelve thirteen"));
        var chunks = service.chunk(source, pages);
        assertTrue(chunks.size() > 1);
        assertEquals(1, chunks.getFirst().pageFrom());
        assertEquals(3, chunks.getLast().pageTo());
        assertEquals(chunks, service.chunk(source, pages));
        assertNotEquals(chunks.getFirst().chunkId(), service.chunk(
                new ChunkSource("other", "course", "document", 1), pages).getFirst().chunkId());
        assertNotEquals(chunks.getFirst().chunkId(), service.chunk(
                new ChunkSource("tenant", "course", "document", 2), pages).getFirst().chunkId());
        for (int index = 0; index < chunks.size(); index++) {
            assertEquals(index, chunks.get(index).chunkIndex());
            assertEquals(source, chunks.get(index).source());
            assertFalse(chunks.get(index).text().isBlank());
        }
    }

    @Test
    void splitsLongUnspacedOcrAndEmojiWithoutInvalidSurrogates() {
        String text = "漢字😀abcdef0123456789".repeat(80);
        var chunks = service.chunk(source, List.of(new ExtractedPage(1, text)));
        assertTrue(chunks.size() > 1);
        for (var chunk : chunks) {
            assertFalse(chunk.text().isBlank());
            assertFalse(chunk.text().contains("\uFFFD"));
            assertTrue(tokenizer.count(chunk.text()) <= config.maxTokens());
            assertTrue(tokenizer.count(config.prefix() + chunk.text()) + config.specialTokenOverhead()
                    <= config.maxInputTokens());
            assertEquals(1, chunk.pageFrom());
            assertEquals(1, chunk.pageTo());
        }
    }

    @Test
    void emptyAndShortInputs() {
        assertTrue(service.chunk(source, List.of()).isEmpty());
        assertTrue(service.chunk(source, List.of(new ExtractedPage(1, "  "))).isEmpty());
        assertEquals("hello world", service.chunk(source, List.of(new ExtractedPage(1, "hello world")))
                .getFirst().text());
    }

    @Test
    void rejectsInvalidInputs() {
        assertThrows(IllegalArgumentException.class, () -> service.chunk(null, List.of()));
        assertThrows(IllegalArgumentException.class, () -> service.chunk(source, null));
        assertThrows(IllegalArgumentException.class, () -> service.chunk(source, List.of(new ExtractedPage(1, null))));
        assertThrows(IllegalArgumentException.class, () -> service.chunk(source, List.of(new ExtractedPage(2, "text"))));
        assertThrows(IllegalArgumentException.class, () -> tokenizer.count(null));
        assertThrows(IllegalArgumentException.class, () -> service.chunk(source,
                List.of(new ExtractedPage(1, String.valueOf((char) 0xD800)))));
    }

    @Test
    void contentAndConfigurationAffectIdentity() {
        var pages = List.of(new ExtractedPage(1, "alpha beta"));
        String id = service.chunk(source, pages).getFirst().chunkId();
        assertNotEquals(id, service.chunk(source, List.of(new ExtractedPage(1, "alpha gamma"))).getFirst().chunkId());
        var alternate = new ChunkingService(new ChunkingConfiguration(
                "test-model", "revision-2", "cl100k_base", 64, 2, "passage: ", 12, 2), tokenizer);
        assertNotEquals(id, alternate.chunk(source, pages).getFirst().chunkId());
    }

    @Test
    void respectsOverlapAndCombinedInputBudget() {
        var limited = new ChunkingConfiguration("model", "revision", "cl100k_base",
                10, 2, "passage: ", 6, 2);
        var limitedService = new ChunkingService(limited, tokenizer);
        var chunks = limitedService.chunk(source, List.of(new ExtractedPage(1,
                "one two three four five six seven eight nine ten eleven twelve")));
        assertTrue(chunks.size() > 1);
        for (var chunk : chunks) {
            assertTrue(tokenizer.count(limited.prefix() + chunk.text()) + limited.specialTokenOverhead()
                    <= limited.maxInputTokens());
            assertTrue(tokenizer.count(chunk.text()) <= limited.maxTokens());
        }
        String first = chunks.getFirst().text();
        String second = chunks.get(1).text();
        int overlap = Math.min(first.length(), second.length());
        while (overlap > 0 && !first.endsWith(second.substring(0, overlap))) overlap--;
        assertTrue(overlap > 0);
        assertTrue(tokenizer.count(second.substring(0, overlap)) <= limited.overlapTokens());
    }
}
