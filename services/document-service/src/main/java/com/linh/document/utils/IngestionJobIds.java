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
     * Tạo logical job từ document và phiên bản đã xác minh.
     * @param documentId định danh document
     * @param version phiên bản document
     * @return logical job ổn định
     */
    public static String forIdentity(String documentId, int version) {
        if (documentId == null || documentId.isBlank() || version <= 0) {
            throw new IllegalArgumentException("Invalid document identity");
        }
        return String.join(SEPARATOR, DocumentContract.JOB_PREFIX, documentId,
                DocumentContract.VERSION_PREFIX, Integer.toString(version));
    }

    /**
     * Returns the canonical job identity for a document version.
     * @param documentId document identifier
     * @param documentVersion document version
     * @return stable logical job identity
     */
    public static String forVersion(String documentId, int documentVersion) {
        return forIdentity(documentId, documentVersion);
    }
}
