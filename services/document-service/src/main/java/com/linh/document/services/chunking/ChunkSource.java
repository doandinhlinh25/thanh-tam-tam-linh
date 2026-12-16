package com.linh.document.services.chunking;

/** Nguồn tài liệu do Document Service xác minh trước khi chia đoạn. */
public record ChunkSource(String tenantId, String courseId, String documentId, int documentVersion) {
    /**
     * Kiểm tra định danh nguồn trước khi tạo chunk có thể được lập chỉ mục.
     */
    public ChunkSource {
        if (tenantId == null || tenantId.isBlank() || courseId == null || courseId.isBlank()
                || documentId == null || documentId.isBlank() || documentVersion < 1) {
            throw new IllegalArgumentException("Invalid chunk source");
        }
    }
}
