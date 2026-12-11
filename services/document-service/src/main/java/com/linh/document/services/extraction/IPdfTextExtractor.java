package com.linh.document.services.extraction;

import java.util.List;

/** Tách văn bản theo trang để worker xử lý ở các bước sau. */
public interface IPdfTextExtractor {
    /**
     * Đọc PDF có lớp văn bản mà không thay đổi nội dung Unicode.
     *
     * @param pdfBytes dữ liệu PDF từ kho riêng tư
     * @return các trang theo thứ tự gốc, bao gồm trang trống
     * @throws PdfExtractionException khi PDF hỏng hoặc không có lớp văn bản
     */
    List<ExtractedPage> extract(byte[] pdfBytes);
}
