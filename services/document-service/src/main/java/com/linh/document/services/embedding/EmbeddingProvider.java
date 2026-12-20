package com.linh.document.services.embedding;

import java.util.List;

/** Return one raw vector per input, in input order. */
@FunctionalInterface
public interface EmbeddingProvider {
    List<double[]> embed(EmbeddingProfile profile, List<String> texts);

    /** Only transient failures are eligible for bounded retry. */
    final class Unavailable extends RuntimeException {
        public Unavailable() { super("Embedding provider unavailable"); }
    }
}
