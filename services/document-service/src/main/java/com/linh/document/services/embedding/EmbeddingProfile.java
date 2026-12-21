package com.linh.document.services.embedding;

import java.util.List;
import java.util.stream.IntStream;

/** Immutable model/index identity. Cosine similarity uses unit-length vectors. */
public record EmbeddingProfile(String model, String revision, String indexVersion, int dimension, int batchSize) {
    public static final String QWEN_MODEL = "Qwen/Qwen3-Embedding-0.6B";
    public static final String QWEN_REVISION = "97b0c614be4d77ee51c0cef4e5f07c00f9eb65b3";
    public static final String QWEN_INDEX = "qwen3e-0.6b-1024-v1";
    public static final int QWEN_DIMENSION = 1024;

    public EmbeddingProfile {
        for (String value : new String[]{model, revision, indexVersion}) {
            if (value == null || !value.matches("[a-zA-Z0-9][a-zA-Z0-9._/-]{0,127}"))
                throw new IllegalArgumentException("Missing or invalid embedding identity");
        }
        if ("unversioned-alias".equals(revision) || dimension < 1 || dimension > 4096
                || batchSize < 1 || batchSize > 32)
            throw new IllegalArgumentException("Invalid embedding limits or revision");
    }

    /** This deployment returns its native width and rejects Matryoshka requests. */
    boolean usesNativeQwenWidth() {
        return QWEN_MODEL.equals(model) && QWEN_REVISION.equals(revision)
                && QWEN_INDEX.equals(indexVersion) && dimension == QWEN_DIMENSION;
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
