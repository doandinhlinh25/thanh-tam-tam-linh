package com.linh.document.services.chunking;

/** Bộ đếm token theo phiên bản encoding xác định. */
public interface ChunkTokenizer {
    /** @return định danh encoding dùng cho phép đếm */
    String version();

    /**
     * Đếm toàn bộ nội dung, không cắt hoặc thay thế token đặc biệt.
     * @param text văn bản cần đếm
     * @return số token của văn bản
     * @throws IllegalArgumentException nếu văn bản không hợp lệ
     */
    int count(String text);
}
