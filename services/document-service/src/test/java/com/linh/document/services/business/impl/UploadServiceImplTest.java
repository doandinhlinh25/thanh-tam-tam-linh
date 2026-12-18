package com.linh.document.services.business.impl;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.reset;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.linh.document.constants.DocumentContract;
import com.linh.document.exception.DocumentException;
import com.linh.document.exception.RegistrationOutcomeUnknownException;
import com.linh.document.entity.Documents;
import com.linh.document.repository.DocumentsRepository;
import com.linh.document.services.business.IUploadService;
import com.linh.document.services.authorization.AuthorizedUploader;
import com.linh.document.services.storage.IDocumentObjectStore;
import com.linh.document.services.queue.impl.IngestionIntentPublisher;
import jakarta.validation.Validator;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Optional;
import java.util.Set;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.MockitoAnnotations;

class UploadServiceImplTest {
    private static final String TENANT_ID = "tenant-a";
    private static final String OTHER_TENANT_ID = "tenant-b";
    private static final String COURSE_ID = "course-a";
    private static final String USER_ID = "user-a";
    private static final String KEY = "upload-key";
    private static final String FILE_NAME = "lesson.pdf";
    private static final byte[] PDF_BYTES = "%PDF-1.7\ncontent".getBytes(StandardCharsets.US_ASCII);
    @Mock private DocumentsRepository repository;
    @Mock private IDocumentObjectStore objectStore;
    @Mock private IngestionIntentPublisher publisher;
    @Mock private Validator validator;
    private IUploadService service;

    @BeforeEach
    void setUp() {
        MockitoAnnotations.openMocks(this);
        when(validator.validate(any(Documents.class))).thenReturn(Set.of());
        when(publisher.publish(any(Documents.class), anyLong())).thenReturn(true);
        service = new UploadServiceImpl(repository, objectStore, publisher, validator, 60000);
    }

    @Test
    void uncertainRegistrationKeepsObjectAndDoesNotPublish() {
        AuthorizedUploader uploader = new AuthorizedUploader(TENANT_ID, USER_ID);
        when(repository.createIfAbsent(any(Documents.class))).thenThrow(
                new RegistrationOutcomeUnknownException(new IllegalStateException("commit unknown")));
        assertThrows(RegistrationOutcomeUnknownException.class,
                () -> service.upload(COURSE_ID, KEY, FILE_NAME, PDF_BYTES, uploader));
        verify(objectStore, never()).remove(any());
        verify(publisher, never()).publish(any(Documents.class), anyLong());
    }

    @Test
    void storesUsingVerifiedTenantAndQueuesDocument() {
        AuthorizedUploader uploader = new AuthorizedUploader(TENANT_ID, USER_ID);
        when(repository.createIfAbsent(any(Documents.class))).thenAnswer(invocation -> invocation.getArgument(0));
        when(repository.markQueued(any(Documents.class))).thenAnswer(invocation -> {
            Documents input = invocation.getArgument(0);
            return withStatus(input, DocumentContract.QUEUED);
        });

        Documents result = service.upload(COURSE_ID, KEY, FILE_NAME, PDF_BYTES, uploader);

        ArgumentCaptor<Documents> saved = ArgumentCaptor.forClass(Documents.class);
        verify(repository).createIfAbsent(saved.capture());
        assertEquals(TENANT_ID, saved.getValue().tenantId());
        assertEquals(USER_ID, saved.getValue().uploaderUserId());
        assertEquals(DocumentContract.QUEUED, result.status());
        verify(objectStore).put(saved.getValue().storageKey(), PDF_BYTES);
        verify(publisher).publish(any(Documents.class), eq(60000L));
    }

    @Test void rejectsQuotaBeforeWritingAndRetainsReservationUntilCleanupConfirmation() {
        var quota = mock(com.linh.document.services.storage.StorageQuotaService.class);
        ((UploadServiceImpl) service).setStorageQuota(quota);
        doThrow(new DocumentException(org.springframework.http.HttpStatus.CONFLICT, "STORAGE_QUOTA_EXCEEDED", "full"))
                .when(quota).reserve(eq(TENANT_ID), eq("course"), anyString(), eq((long) PDF_BYTES.length));
        assertThrows(DocumentException.class, () -> service.upload(COURSE_ID, KEY, FILE_NAME, PDF_BYTES, new AuthorizedUploader(TENANT_ID, USER_ID)));
        verifyNoInteractions(objectStore);
        reset(quota);
        when(quota.enabled()).thenReturn(true);
        doThrow(new IllegalStateException("uncertain S3 write")).when(objectStore).put(anyString(), any());
        doThrow(new IllegalStateException("cleanup failed")).when(objectStore).remove(anyString());
        assertThrows(IllegalStateException.class, () -> service.upload(COURSE_ID, KEY, FILE_NAME, PDF_BYTES, new AuthorizedUploader(TENANT_ID, USER_ID)));
        verify(quota, never()).release(anyString(), anyString(), anyString());
        reset(objectStore);
        doThrow(new IllegalStateException("S3 failed")).when(objectStore).put(anyString(), any());
        assertThrows(IllegalStateException.class, () -> service.upload(COURSE_ID, KEY, FILE_NAME, PDF_BYTES, new AuthorizedUploader(TENANT_ID, USER_ID)));
        verify(quota).release(eq(TENANT_ID), eq("course"), anyString());
    }
    @Test void quotaEnabledDoesNotRefundOrRemoveObjectsAfterAnAmbiguousInsert() {
        var quota = mock(com.linh.document.services.storage.StorageQuotaService.class);
        when(quota.enabled()).thenReturn(true);
        ((UploadServiceImpl) service).setStorageQuota(quota);
        when(repository.createIfAbsent(any(Documents.class))).thenThrow(new IllegalStateException("unknown insert outcome"));
        assertThrows(IllegalStateException.class, () -> service.upload(COURSE_ID, KEY, FILE_NAME, PDF_BYTES, new AuthorizedUploader(TENANT_ID, USER_ID)));
        verify(objectStore, never()).remove(anyString());
        verify(quota, never()).release(anyString(), anyString(), anyString());
    }

    @Test
    void reusesSameContentWithoutStoringAgain() {
        AuthorizedUploader uploader = new AuthorizedUploader(TENANT_ID, USER_ID);
        when(repository.findByTenantIdAndCourseIdAndUploaderUserIdAndIdempotencyKey(TENANT_ID, COURSE_ID, USER_ID, KEY))
                .thenReturn(Optional.of(existingRecord(DocumentContract.QUEUED)));

        Documents result = service.upload(COURSE_ID, KEY, FILE_NAME, PDF_BYTES, uploader);

        assertEquals(DocumentContract.QUEUED, result.status());
        verify(repository, never()).createIfAbsent(any(Documents.class));
        verify(publisher, never()).publish(any(Documents.class), anyLong());
    }

    @Test
    void rejectsChangedContentForSameKey() {
        AuthorizedUploader uploader = new AuthorizedUploader(TENANT_ID, USER_ID);
        when(repository.findByTenantIdAndCourseIdAndUploaderUserIdAndIdempotencyKey(TENANT_ID, COURSE_ID, USER_ID, KEY))
                .thenReturn(Optional.of(existingRecord(DocumentContract.QUEUED)));

        DocumentException error = assertThrows(DocumentException.class,
                () -> service.upload(COURSE_ID, KEY, FILE_NAME, "%PDF-new".getBytes(StandardCharsets.US_ASCII), uploader));

        assertEquals("DOCUMENT_IDEMPOTENCY_CONFLICT", error.code());
        verify(repository, never()).createIfAbsent(any(Documents.class));
    }

    @Test
    void scopesLookupToVerifiedTenant() {
        AuthorizedUploader uploader = new AuthorizedUploader(OTHER_TENANT_ID, USER_ID);
        when(repository.createIfAbsent(any(Documents.class))).thenAnswer(invocation -> invocation.getArgument(0));
        when(repository.markQueued(any(Documents.class))).thenAnswer(invocation ->
                withStatus(invocation.getArgument(0), DocumentContract.QUEUED));

        service.upload(COURSE_ID, KEY, FILE_NAME, PDF_BYTES, uploader);

        verify(repository).findByTenantIdAndCourseIdAndUploaderUserIdAndIdempotencyKey(
                OTHER_TENANT_ID, COURSE_ID, USER_ID, KEY);
        verify(repository, never()).findByTenantIdAndCourseIdAndUploaderUserIdAndIdempotencyKey(
                TENANT_ID, COURSE_ID, USER_ID, KEY);
        verify(publisher, times(1)).publish(any(Documents.class), anyLong());
    }

    @Test
    void removesNewPdfAndReusesConcurrentUpload() {
        AuthorizedUploader uploader = new AuthorizedUploader(TENANT_ID, USER_ID);
        Documents concurrent = existingRecord(DocumentContract.QUEUED);
        when(repository.createIfAbsent(any(Documents.class))).thenReturn(null);
        when(repository.findByTenantIdAndCourseIdAndUploaderUserIdAndIdempotencyKey(
                TENANT_ID, COURSE_ID, USER_ID, KEY)).thenReturn(Optional.empty(), Optional.of(concurrent));

        Documents result = service.upload(COURSE_ID, KEY, FILE_NAME, PDF_BYTES, uploader);

        assertEquals(concurrent.documentId(), result.documentId());
        ArgumentCaptor<String> storageKey = ArgumentCaptor.forClass(String.class);
        verify(objectStore).put(storageKey.capture(), eq(PDF_BYTES));
        verify(objectStore).remove(storageKey.getValue());
        verify(publisher, never()).publish(any(Documents.class), anyLong());
    }

    @Test
    void removesStoredPdfWhenMetadataWriteFails() {
        AuthorizedUploader uploader = new AuthorizedUploader(TENANT_ID, USER_ID);
        when(repository.createIfAbsent(any(Documents.class))).thenThrow(new IllegalStateException("database unavailable"));

        assertThrows(IllegalStateException.class,
                () -> service.upload(COURSE_ID, KEY, FILE_NAME, PDF_BYTES, uploader));

        ArgumentCaptor<String> storageKey = ArgumentCaptor.forClass(String.class);
        verify(objectStore).put(storageKey.capture(), eq(PDF_BYTES));
        verify(objectStore).remove(storageKey.getValue());
        verify(publisher, never()).publish(any(Documents.class), anyLong());
    }

    @Test
    void leavesMetadataUploadedWhenQueueFailsForRetry() {
        AuthorizedUploader uploader = new AuthorizedUploader(TENANT_ID, USER_ID);
        when(repository.createIfAbsent(any(Documents.class))).thenAnswer(invocation -> invocation.getArgument(0));
        doThrow(new IllegalStateException("redis unavailable")).when(publisher).publish(any(Documents.class), anyLong());

        assertThrows(IllegalStateException.class,
                () -> service.upload(COURSE_ID, KEY, FILE_NAME, PDF_BYTES, uploader));

        verify(repository, never()).markQueued(any(Documents.class));
    }

    @Test
    void doesNotMarkQueuedOrFallbackWhenDurablePublicationIsUnconfirmed() {
        AuthorizedUploader uploader = new AuthorizedUploader(TENANT_ID, USER_ID);
        when(repository.createIfAbsent(any(Documents.class))).thenAnswer(invocation -> invocation.getArgument(0));
        when(publisher.publish(any(Documents.class), anyLong())).thenReturn(false);

        DocumentException error = assertThrows(DocumentException.class,
                () -> service.upload(COURSE_ID, KEY, FILE_NAME, PDF_BYTES, uploader));

        assertEquals("DOCUMENT_QUEUE_UNAVAILABLE", error.code());
        verify(repository, never()).markQueued(any(Documents.class));
        verify(publisher).publish(any(Documents.class), anyLong());
        verify(objectStore, never()).remove(any());
    }

    @Test
    void retriesUploadedRecordWithoutStoringAgain() {
        AuthorizedUploader uploader = new AuthorizedUploader(TENANT_ID, USER_ID);
        Documents uploaded = existingRecord(DocumentContract.UPLOADED);
        when(repository.findByTenantIdAndCourseIdAndUploaderUserIdAndIdempotencyKey(
                TENANT_ID, COURSE_ID, USER_ID, KEY)).thenReturn(Optional.of(uploaded));
        when(repository.markQueued(uploaded)).thenReturn(withStatus(uploaded, DocumentContract.QUEUED));
        Documents result = service.upload(COURSE_ID, KEY, FILE_NAME, PDF_BYTES, uploader);
        assertEquals(DocumentContract.QUEUED, result.status());
        verify(publisher).publish(uploaded, 60000);
        verify(repository).markQueued(uploaded);
        verify(objectStore, never()).put(any(), any());
        verify(repository, never()).createIfAbsent(any(Documents.class));
    }

    @Test
    void storageFailurePreventsMetadataAndQueueWrites() {
        AuthorizedUploader uploader = new AuthorizedUploader(TENANT_ID, USER_ID);
        doThrow(new IllegalStateException("storage unavailable")).when(objectStore).put(any(), any());
        assertThrows(IllegalStateException.class,
                () -> service.upload(COURSE_ID, KEY, FILE_NAME, PDF_BYTES, uploader));
        verify(repository, never()).createIfAbsent(any(Documents.class));
        verify(publisher, never()).publish(any(Documents.class), anyLong());
    }

    @Test
    void preservesDatabaseFailureWhenCleanupAlsoFails() {
        AuthorizedUploader uploader = new AuthorizedUploader(TENANT_ID, USER_ID);
        IllegalStateException databaseError = new IllegalStateException("database unavailable");
        when(repository.createIfAbsent(any(Documents.class))).thenThrow(databaseError);
        doThrow(new IllegalStateException("cleanup unavailable")).when(objectStore).remove(any());
        IllegalStateException result = assertThrows(IllegalStateException.class,
                () -> service.upload(COURSE_ID, KEY, FILE_NAME, PDF_BYTES, uploader));
        assertEquals(databaseError, result);
        assertEquals(1, result.getSuppressed().length);
        verify(publisher, never()).publish(any(Documents.class), anyLong());
    }

    @Test
    void surfacesCleanupFailureAfterConcurrentInsertWithoutQueueing() {
        AuthorizedUploader uploader = new AuthorizedUploader(TENANT_ID, USER_ID);
        when(repository.createIfAbsent(any(Documents.class))).thenReturn(null);
        doThrow(new IllegalStateException("cleanup unavailable")).when(objectStore).remove(any());
        assertThrows(IllegalStateException.class,
                () -> service.upload(COURSE_ID, KEY, FILE_NAME, PDF_BYTES, uploader));
        verify(publisher, never()).publish(any(Documents.class), anyLong());
    }

    private Documents existingRecord(String status) {
        return new Documents("document-a", TENANT_ID, COURSE_ID, USER_ID, KEY, FILE_NAME, PDF_BYTES.length,
                "275904d2c62c45e21f420f0e323ec3518a0c6223623ed1f89b9d1ebd9a5ddff3", "private-key",
                DocumentContract.COURSE_SCOPE, status,
                DocumentContract.INITIAL_DOCUMENT_VERSION, null, null, Instant.EPOCH, Instant.EPOCH);
    }

    private Documents withStatus(Documents input, String status) {
        return new Documents(input.documentId(), input.tenantId(), input.courseId(), input.uploaderUserId(),
                input.idempotencyKey(), input.fileName(), input.byteSize(), input.checksumSha256(),
                input.storageKey(), input.accessScope(), status,
                input.documentVersion(), input.pageCount(), input.failureCode(), input.createdAt(), input.updatedAt());
    }
}
