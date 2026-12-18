package com.linh.document.services.extraction;

/** Văn bản của một trang PDF, giữ nguyên số trang gốc bắt đầu từ một. */
public record ExtractedPage(int pageNumber, String text) {
}
