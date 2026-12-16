package com.linh.document.services.chunking;

import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class ChunkingServiceConfigurationTest {
    @Test
    void rejectsInvalidLimitsAndIdentity() {
        assertThrows(IllegalArgumentException.class, () -> new ChunkingConfiguration(
                "", "revision", "cl100k_base", 64, 0, "", 12, 2));
        assertThrows(IllegalArgumentException.class, () -> new ChunkingConfiguration(
                "model", "", "cl100k_base", 64, 0, "", 12, 2));
        assertThrows(IllegalArgumentException.class, () -> new ChunkingConfiguration(
                "model", "revision", "cl100k_base", 64, 0, "", 12, 12));
        assertThrows(IllegalArgumentException.class, () -> new ChunkingConfiguration(
                "model", "revision", "cl100k_base", 0, 0, "", 12, 2));
        assertThrows(IllegalArgumentException.class, () -> new ChunkingConfiguration(
                "model", "revision", "cl100k_base", 64, -1, "", 12, 2));
    }

    @Test
    void rejectsMismatchedTokenizer() {

        assertThrows(IllegalArgumentException.class, () -> new ChunkingService(new ChunkingConfiguration("model", "revision", "unknown", 64, 0, "", 12, 2), new Cl100kTokenizer()));
    }
}
