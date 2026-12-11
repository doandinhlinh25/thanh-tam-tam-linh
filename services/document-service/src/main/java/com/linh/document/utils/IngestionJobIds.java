package com.linh.document.utils;

import com.linh.document.constants.DocumentContract;
import com.linh.document.entity.Documents;

/** Mã tác vụ cố định dùng chung cho hàng đợi và cơ sở dữ liệu. */
public final class IngestionJobIds {
    private static final String SEPARATOR = "-";

    private IngestionJobIds() {
    }

    /**
     * Tạo mã xác định cho một phiên bản tài liệu.
     *
     * @param document tài liệu
     * @return mã tác vụ xử lý dữ liệu
     */
    public static String forDocument(Documents document) {
        return forIdentity(document.documentId(), document.documentVersion());
    }

    /**
     * Tạo cùng một mã tác vụ xác định cho upload và các lần xử lý lại.
     *
     * @param documentId định danh tài liệu
     * @param documentVersion phiên bản tài liệu
     * @return mã tác vụ xử lý dữ liệu
     */
    public static String forVersion(String documentId, int documentVersion) {
        return forIdentity(documentId, documentVersion);
    }

    /**
     * Tạo mã tác vụ từ định danh tài liệu đã xác minh.
     *
     * @param documentId định danh tài liệu
     * @param version phiên bản tài liệu
     * @return mã tác vụ ổn định
     */
    public static String forIdentity(String documentId, int version) {
        if (documentId == null || documentId.isBlank() || version <= 0) {
            throw new IllegalArgumentException("Invalid document identity");
        }
        return String.join(SEPARATOR, DocumentContract.JOB_PREFIX, documentId,
                DocumentContract.VERSION_PREFIX, Integer.toString(version));
    }
}
