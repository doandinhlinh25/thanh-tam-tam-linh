package com.linh.document.services.extraction.impl;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import com.linh.document.services.extraction.ExtractedPage;
import com.linh.document.services.extraction.PdfExtractionException;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.List;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.font.PDType1Font;
import org.apache.pdfbox.pdmodel.font.PDType0Font;
import org.apache.pdfbox.pdmodel.font.Standard14Fonts;
import org.junit.jupiter.api.Test;

/** Kiểm tra extraction bằng PDF tổng hợp, không chứa tài liệu người dùng. */
class PdfBoxTextExtractorTest {
    private final PdfBoxTextExtractor extractor = new PdfBoxTextExtractor();

    @Test
    void preservesPageOrderAndBlankPageNumbers() throws IOException {
        byte[] pdf = syntheticPdf();
        List<ExtractedPage> pages = extractor.extract(pdf);
        assertEquals(List.of(1, 2, 3), pages.stream().map(ExtractedPage::pageNumber).toList());
        assertEquals("First page", pages.get(0).text());
        assertEquals("", pages.get(1).text());
        assertEquals("Third page", pages.get(2).text());
    }

    @Test
    void rejectsPdfWithoutTextLayer() throws IOException {
        try (PDDocument document = new PDDocument(); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            document.addPage(new PDPage());
            document.save(output);
            PdfExtractionException error = assertThrows(PdfExtractionException.class,
                    () -> extractor.extract(output.toByteArray()));
            assertEquals(PdfExtractionException.TEXT_NOT_FOUND, error.errorCode());
        }
    }

    @Test
    void rejectsEmptyAndCorruptPdf() {
        assertEquals(PdfExtractionException.PDF_INVALID,
                assertThrows(PdfExtractionException.class, () -> extractor.extract(new byte[0])).errorCode());
        assertEquals(PdfExtractionException.PDF_INVALID,
                assertThrows(PdfExtractionException.class, () -> extractor.extract(new byte[] {1, 2, 3})).errorCode());
    }

    @Test
    void preservesVietnameseUnicode() throws IOException {
        String expected = "Tiếng Việt: học tập và dữ liệu";
        try (PDDocument document = new PDDocument(); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            PDPage page = new PDPage();
            document.addPage(page);
            try (PDPageContentStream stream = new PDPageContentStream(document, page)) {
                stream.beginText();
                stream.setFont(PDType0Font.load(document,
                        getClass().getResourceAsStream("/fonts/NotoSans.ttf")), 12);
                stream.newLineAtOffset(50, 700);
                stream.showText(expected);
                stream.endText();
            }
            document.save(output);
            assertEquals(expected, extractor.extract(output.toByteArray()).get(0).text());
        }
    }

    private byte[] syntheticPdf() throws IOException {
        try (PDDocument document = new PDDocument(); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            PDPage first = new PDPage();
            document.addPage(first);
            writeText(document, first, "First page");
            document.addPage(new PDPage());
            PDPage third = new PDPage();
            document.addPage(third);
            writeText(document, third, "Third page");
            document.save(output);
            return output.toByteArray();
        }
    }

    private void writeText(PDDocument document, PDPage page, String text) throws IOException {
        try (PDPageContentStream stream = new PDPageContentStream(document, page)) {
            stream.beginText();
            stream.setFont(new PDType1Font(Standard14Fonts.FontName.HELVETICA), 12);
            stream.newLineAtOffset(50, 700);
            stream.showText(text);
            stream.endText();
        }
    }
}
