package com.linh.document.services.extraction.impl;

import com.linh.document.services.extraction.ExtractedPage;
import com.linh.document.services.extraction.IPdfTextExtractor;
import com.linh.document.services.extraction.PdfExtractionException;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.text.PDFTextStripper;
import org.springframework.stereotype.Component;

/** Đọc lớp văn bản PDF theo đúng số trang, không thực hiện OCR. */
@Component
public class PdfBoxTextExtractor implements IPdfTextExtractor {
    /**
     * Tách từng trang, giữ trang trống để không làm lệch số trang citation.
     *
     * @param pdfBytes dữ liệu PDF đã lấy từ object storage
     * @return trang theo thứ tự gốc
     * @throws PdfExtractionException nếu PDF hỏng hoặc toàn bộ không có text
     */
    @Override
    public List<ExtractedPage> extract(byte[] pdfBytes) {
        if (pdfBytes == null || pdfBytes.length == 0) {
            throw new PdfExtractionException(PdfExtractionException.PDF_INVALID);
        }
        try (PDDocument document = Loader.loadPDF(pdfBytes)) {
            if (document.getNumberOfPages() == 0) {
                throw new PdfExtractionException(PdfExtractionException.TEXT_NOT_FOUND);
            }
            PDFTextStripper stripper = new PDFTextStripper();
            stripper.setSortByPosition(true);
            List<ExtractedPage> pages = new ArrayList<>(document.getNumberOfPages());
            boolean hasText = false;
            int pageNumber;
            String text;
            for (pageNumber = 1; pageNumber <= document.getNumberOfPages(); pageNumber++) {
                stripper.setStartPage(pageNumber);
                stripper.setEndPage(pageNumber);
                text = stripper.getText(document).strip();
                pages.add(new ExtractedPage(pageNumber, text));
                hasText |= !text.isBlank();
            }
            if (!hasText) {
                throw new PdfExtractionException(PdfExtractionException.TEXT_NOT_FOUND);
            }
            return List.copyOf(pages);
        } catch (IOException | IllegalArgumentException error) {
            throw new PdfExtractionException(PdfExtractionException.PDF_INVALID);
        }
    }
}
