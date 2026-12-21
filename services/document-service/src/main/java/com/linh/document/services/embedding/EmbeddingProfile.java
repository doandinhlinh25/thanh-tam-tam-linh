package com.linh.document.services.embedding;

import java.util.List;
import java.util.stream.IntStream;

/**
 * Immutable model/index identity. Cosine similarity uses unit-length vectors.
 *
 * <p>{@code requestDimensions} controls whether the {@code dimensions} field is sent. Servers that
 * return only the model's native width (for example vLLM without Matryoshka enabled) reject it, so
 * such deployments set it to false. The returned width is checked against {@code dimension} either way.
 */
public record EmbeddingProfile(String model, String revision, String indexVersion, int dimension, int batchSize,
        boolean requestDimensions) {

    public EmbeddingProfile(String model, String revision, String indexVersion, int dimension, int batchSize) {
        this(model, revision, indexVersion, dimension, batchSize, true);
    }

    public EmbeddingProfile {
        for (String value : new String[]{model, revision, indexVersion}) {
            if (value == null || !value.matches("[a-zA-Z0-9][a-zA-Z0-9._/-]{0,127}"))
                throw new IllegalArgumentException("Missing or invalid embedding identity");
        }
        if ("unversioned-alias".equals(revision) || dimension < 1 || dimension > 4096
                || batchSize < 1 || batchSize > 32)
            throw new IllegalArgumentException("Invalid embedding limits or revision");
    }

    /** Reject malformed results before any persistence. */
    public List<Double> normalize(double[] values) {
        if (values == null || values.length != dimension) throw new IllegalArgumentException("Wrong dimension");
        double length = 0;
        for (double value : values) length = Math.hypot(length, value);
        if (!Double.isFinite(length) || length < Double.MIN_NORMAL)
            throw new IllegalArgumentException("Invalid vector");
        double norm = length;
        return IntStream.range(0, dimension).mapToObj(i -> values[i] / norm).toList();
    }
}
