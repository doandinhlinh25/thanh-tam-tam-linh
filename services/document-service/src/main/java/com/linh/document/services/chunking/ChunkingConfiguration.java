package com.linh.document.services.chunking;

/**
 * Giới hạn đầu vào do cấu hình model cung cấp.
 *
 * @param modelId định danh model đã chọn
 * @param modelRevision phiên bản hoặc định danh alias được ghi nhận rõ
 * @param tokenizerVersion encoding tương thích model
 * @param maxInputTokens giới hạn toàn bộ đầu vào model
 * @param specialTokenOverhead số token đặc biệt được dành riêng
 * @param prefix tiền tố thực tế gửi cùng văn bản
 * @param maxTokens ngân sách nội dung mỗi chunk
 * @param overlapTokens giới hạn token lặp
 */
public record ChunkingConfiguration(String modelId, String modelRevision, String tokenizerVersion,
        int maxInputTokens, int specialTokenOverhead, String prefix, int maxTokens, int overlapTokens) {
    /** Từ chối cấu hình thiếu hoặc không có ngân sách để tiến lên. */
    public ChunkingConfiguration {
        if (modelId == null || modelId.isBlank() || modelRevision == null || modelRevision.isBlank()
                || tokenizerVersion == null || tokenizerVersion.isBlank() || prefix == null
                || !isUnicode(modelId) || !isUnicode(modelRevision) || !isUnicode(tokenizerVersion) || !isUnicode(prefix)
                || maxInputTokens < 1 || specialTokenOverhead < 0 || specialTokenOverhead >= maxInputTokens
                || maxTokens < 1 || maxTokens > maxInputTokens - specialTokenOverhead
                || overlapTokens < 0 || overlapTokens >= maxTokens) {
            throw new IllegalArgumentException("Invalid chunking configuration");
        }
    }

    private static boolean isUnicode(String value) {
        return java.nio.charset.StandardCharsets.UTF_8.newEncoder().canEncode(value);
    }
}
