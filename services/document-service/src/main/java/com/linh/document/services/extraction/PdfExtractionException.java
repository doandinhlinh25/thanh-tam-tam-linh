package com.linh.document.services.extraction;

/** Lỗi trích xuất an toàn, không chứa văn bản hoặc byte của tài liệu. */
public class PdfExtractionException extends RuntimeException {
    /** PDF không có văn bản có thể trích xuất. */
    public static final String TEXT_NOT_FOUND = "PDF_TEXT_NOT_FOUND";
    /** Byte đầu vào không tạo thành PDF có thể đọc. */
    public static final String PDF_INVALID = "DOCUMENT_FILE_INVALID";

    private final String errorCode;

    /**
     * Tạo lỗi với mã ổn định cho worker.
     *
     * @param errorCode mã lỗi không chứa nội dung tài liệu
     */
    public PdfExtractionException(String errorCode) {
        super(errorCode);
        this.errorCode = errorCode;
    }

    /**
     * Lấy mã lỗi để worker ghi trạng thái FAILED.
     *
     * @return mã lỗi ổn định
     */
    public String errorCode() {
        return errorCode;
    }
}
