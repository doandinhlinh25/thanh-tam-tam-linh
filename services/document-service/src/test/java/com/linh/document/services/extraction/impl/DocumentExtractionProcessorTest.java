package com.linh.document.services.extraction.impl;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.linh.document.constants.DocumentContract;
import com.linh.document.entity.Documents;
import com.linh.document.repository.DocumentsRepository;
import com.linh.document.repository.ExtractedPagesRepository;
import com.linh.document.services.extraction.PdfExtractionException;
import com.linh.document.services.storage.IDocumentObjectStore;
import com.linh.document.utils.IngestionJobIds;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.Optional;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.font.PDType1Font;
import org.apache.pdfbox.pdmodel.font.Standard14Fonts;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/** Kiểm tra xử lý sự kiện với PDF tổng hợp và kho object giả lập. */
class DocumentExtractionProcessorTest {
    private final DocumentsRepository repository = mock(DocumentsRepository.class);
    private final IDocumentObjectStore storage = mock(IDocumentObjectStore.class);
    private final ExtractedPagesRepository pagesRepository = mock(ExtractedPagesRepository.class);
    private final DocumentExtractionProcessor processor =
            new DocumentExtractionProcessor(repository, storage, new PdfBoxTextExtractor(), pagesRepository);
    private static final String DOCUMENT = "document";
    private static final String TENANT = "tenant";
    private static final String KEY = "private-key";
    private static final int VERSION = 1;

    @BeforeEach
    void queuedDocument() {
        Documents record = mock(Documents.class);
        when(record.storageKey()).thenReturn(KEY);
        when(repository.findByDocumentIdAndTenantId(DOCUMENT, TENANT)).thenReturn(Optional.of(record));
        when(repository.claimExtraction(DocumentContract.PROCESSING, DOCUMENT, TENANT, VERSION,
                DocumentContract.QUEUED)).thenReturn(1);
        when(repository.completeExtraction(org.mockito.ArgumentMatchers.anyInt(),
                org.mockito.ArgumentMatchers.anyString(), org.mockito.ArgumentMatchers.anyString(),
                org.mockito.ArgumentMatchers.anyInt(), org.mockito.ArgumentMatchers.anyString())).thenReturn(1);
        when(repository.updateJobStatus(org.mockito.ArgumentMatchers.anyString(),
                org.mockito.ArgumentMatchers.anyString(), org.mockito.ArgumentMatchers.anyString(),
                org.mockito.ArgumentMatchers.anyInt())).thenReturn(1);
        when(repository.failExtraction(org.mockito.ArgumentMatchers.anyString(),
                org.mockito.ArgumentMatchers.anyString(), org.mockito.ArgumentMatchers.anyString(),
                org.mockito.ArgumentMatchers.anyString(), org.mockito.ArgumentMatchers.anyInt(),
                org.mockito.ArgumentMatchers.anyString())).thenReturn(1);
    }

    @Test
    void readsStoredPdfAndPreservesPages() throws IOException {
        when(storage.get(KEY)).thenReturn(pdf(true));
        var pages = processor.process(DOCUMENT, TENANT, VERSION);
        assertEquals(2, pages.size());
        assertEquals(1, pages.get(0).pageNumber());
        assertEquals("Synthetic text", pages.get(0).text());
        assertEquals(2, pages.get(1).pageNumber());
        assertEquals("", pages.get(1).text());
        verify(pagesRepository).replace(TENANT, DOCUMENT, VERSION, pages);
        verify(repository).completeExtraction(2, DOCUMENT, TENANT, VERSION, DocumentContract.PROCESSING);
    }

    @Test
    void noTextFailsDocumentAndReplayDoesNotReadStorage() throws IOException {
        when(storage.get(KEY)).thenReturn(pdf(false));
        PdfExtractionException error = assertThrows(PdfExtractionException.class,
                () -> processor.process(DOCUMENT, TENANT, VERSION));
        assertEquals(PdfExtractionException.TEXT_NOT_FOUND, error.errorCode());
        verify(repository).failExtraction(DocumentContract.FAILED, PdfExtractionException.TEXT_NOT_FOUND,
                DOCUMENT, TENANT, VERSION, DocumentContract.PROCESSING);
        when(repository.claimExtraction(DocumentContract.PROCESSING, DOCUMENT, TENANT, VERSION,
                DocumentContract.QUEUED)).thenReturn(0);
        Documents failed = mock(Documents.class);
        when(failed.documentVersion()).thenReturn(VERSION);
        when(failed.status()).thenReturn(DocumentContract.FAILED);
        when(failed.failureCode()).thenReturn(PdfExtractionException.TEXT_NOT_FOUND);
        when(repository.findByDocumentIdAndTenantId(DOCUMENT, TENANT)).thenReturn(Optional.of(failed));
        when(repository.findJobStatus(IngestionJobIds.forDocument(DOCUMENT, VERSION), TENANT,
                DOCUMENT, VERSION)).thenReturn(Optional.of(DocumentContract.FAILED));
        assertEquals(0, processor.process(DOCUMENT, TENANT, VERSION).size());
    }

    @Test
    void corruptPdfFailsWithInvalidCode() {
        when(storage.get(KEY)).thenReturn(new byte[] {1, 2, 3});
        assertEquals(PdfExtractionException.PDF_INVALID,
                assertThrows(PdfExtractionException.class,
                        () -> processor.process(DOCUMENT, TENANT, VERSION)).errorCode());
        verify(repository).failExtraction(DocumentContract.FAILED, PdfExtractionException.PDF_INVALID,
                DOCUMENT, TENANT, VERSION, DocumentContract.PROCESSING);
    }

    @Test
    void storageFailurePropagatesForTransactionRollback() {
        when(storage.get(KEY)).thenThrow(new IllegalStateException("storage unavailable"));
        assertThrows(IllegalStateException.class, () -> processor.process(DOCUMENT, TENANT, VERSION));
        verify(repository, never()).releaseExtraction(DocumentContract.QUEUED, DOCUMENT, TENANT,
                VERSION, DocumentContract.PROCESSING);
        verify(repository, never()).failExtraction(anyString(), anyString(), anyString(), anyString(),
                org.mockito.ArgumentMatchers.anyInt(), anyString());
    }

    @Test
    void zeroUpdatedRowsWithoutConfirmedTerminalStateCannotComplete() {
        Documents current = mock(Documents.class);
        when(current.documentVersion()).thenReturn(VERSION);
        when(current.status()).thenReturn(DocumentContract.QUEUED);
        when(repository.findByDocumentIdAndTenantId(DOCUMENT, TENANT)).thenReturn(Optional.of(current));
        when(repository.findJobStatus(IngestionJobIds.forDocument(DOCUMENT, VERSION), TENANT,
                DOCUMENT, VERSION)).thenReturn(Optional.of(DocumentContract.QUEUED));
        assertThrows(IllegalStateException.class,
                () -> processor.failAfterRetries(DOCUMENT, TENANT, VERSION));
    }

    @Test
    void confirmedFailureForSameDocumentAndJobIsIdempotent() {
        Documents current = mock(Documents.class);
        when(current.documentVersion()).thenReturn(VERSION);
        when(current.status()).thenReturn(DocumentContract.FAILED);
        when(current.failureCode()).thenReturn(DocumentContract.RETRY_EXHAUSTED);
        when(repository.findByDocumentIdAndTenantId(DOCUMENT, TENANT)).thenReturn(Optional.of(current));
        when(repository.findJobStatus(IngestionJobIds.forDocument(DOCUMENT, VERSION), TENANT,
                DOCUMENT, VERSION)).thenReturn(Optional.of(DocumentContract.FAILED));
        org.junit.jupiter.api.Assertions.assertDoesNotThrow(
                () -> processor.failAfterRetries(DOCUMENT, TENANT, VERSION));
        org.junit.jupiter.api.Assertions.assertTrue(
                processor.isRetryExhausted(DOCUMENT, TENANT, VERSION));
    }

    @Test
    void wrongVersionOrJobIdentityCannotConfirmFailure() {
        Documents current = mock(Documents.class);
        when(current.documentVersion()).thenReturn(VERSION + 1);
        when(repository.findByDocumentIdAndTenantId(DOCUMENT, TENANT)).thenReturn(Optional.of(current));
        assertThrows(IllegalStateException.class,
                () -> processor.failAfterRetries(DOCUMENT, TENANT, VERSION));
        when(current.documentVersion()).thenReturn(VERSION);
        assertThrows(IllegalStateException.class,
                () -> processor.failAfterRetries(DOCUMENT, TENANT, VERSION));
    }

    @Test
    void staleVersionCannotBeAcknowledgedAsDuplicate() {
        Documents newer = mock(Documents.class);
        when(newer.documentVersion()).thenReturn(VERSION + 1);
        when(repository.findByDocumentIdAndTenantId(DOCUMENT, TENANT)).thenReturn(Optional.of(newer));
        when(repository.claimExtraction(DocumentContract.PROCESSING, DOCUMENT, TENANT, VERSION,
                DocumentContract.QUEUED)).thenReturn(0);
        assertThrows(IllegalStateException.class, () -> processor.process(DOCUMENT, TENANT, VERSION));
    }

    @Test
    void jobUpdateFailureDoesNotConfirmDocumentFailure() {
        when(repository.failQueued(DocumentContract.FAILED, DocumentContract.RETRY_EXHAUSTED,
                DOCUMENT, TENANT, VERSION, DocumentContract.QUEUED)).thenReturn(1);
        when(repository.findJobStatus(IngestionJobIds.forDocument(DOCUMENT, VERSION), TENANT,
                DOCUMENT, VERSION)).thenReturn(Optional.of(DocumentContract.QUEUED));
        when(repository.updateJobStatus(DocumentContract.FAILED, DOCUMENT, TENANT, VERSION)).thenReturn(0);
        assertThrows(IllegalStateException.class,
                () -> processor.failAfterRetries(DOCUMENT, TENANT, VERSION));
    }

    private byte[] pdf(boolean withText) throws IOException {
        try (PDDocument document = new PDDocument(); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            PDPage first = new PDPage();
            document.addPage(first);
            if (withText) {
                try (PDPageContentStream stream = new PDPageContentStream(document, first)) {
                    stream.beginText();
                    stream.setFont(new PDType1Font(Standard14Fonts.FontName.HELVETICA), 12);
                    stream.newLineAtOffset(50, 700);
                    stream.showText("Synthetic text");
                    stream.endText();
                }
            }
            document.addPage(new PDPage());
            document.save(output);
            return output.toByteArray();
        }
    }
}
