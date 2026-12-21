package com.linh.document.services.storage;

/** Lưu tệp PDF trong kho đối tượng riêng tư. */
public interface IDocumentObjectStore {
    /**
     * Tải dữ liệu PDF đã kiểm tra lên kho lưu trữ.
     *
     * @param key khóa lưu trữ đối tượng riêng tư
     * @param content dữ liệu tệp PDF
     */
    void put(String key, byte[] content);

    default void putTyped(String key, byte[] content, String mediaType) { put(key, content); }

    /**
     * Đọc object PDF với giới hạn kích thước đã xác minh.
     * @param key khóa object
     * @param expectedBytes kích thước từ metadata MongoDB
     * @param maxBytes giới hạn tải lên
     * @return nội dung PDF
     */
    byte[] get(String key, long expectedBytes, long maxBytes);

    /**
     * Xóa đối tượng còn lại do các yêu cầu cùng khóa chống trùng cạnh tranh.
     *
     * @param key khóa lưu trữ đối tượng riêng tư
     */
    void remove(String key);

    /** Confirm the original object exists without downloading or exposing it. */
    default boolean exists(String key) {
        throw new com.linh.document.exception.DocumentException(org.springframework.http.HttpStatus.SERVICE_UNAVAILABLE,
                "DOCUMENT_STORAGE_UNAVAILABLE", "Không thể kiểm tra tệp gốc");
    }

    default byte[] read(String key, int maxBytes) {
        throw new com.linh.document.exception.DocumentException(org.springframework.http.HttpStatus.SERVICE_UNAVAILABLE,
                "DOCUMENT_STORAGE_UNAVAILABLE", "Không thể đọc tệp gốc");
    }

    /** True only after both the original and version namespaces have been observed empty. */
    default boolean removeCourseSources(String tenant, String course, String document) {
        throw new UnsupportedOperationException("Course cleanup unavailable");
    }

    /** Bounded cleanup of a server-generated private document prefix; false means more work remains. */
    default boolean removePrefix(String prefix) {
        throw new com.linh.document.exception.DocumentException(org.springframework.http.HttpStatus.SERVICE_UNAVAILABLE,
                "DOCUMENT_STORAGE_UNAVAILABLE", "Chưa thể xóa dữ liệu tệp");
    }
}
