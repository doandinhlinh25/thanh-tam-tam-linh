package com.linh.document.services.storage.impl;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;

import com.linh.document.constants.DocumentContract;
import com.linh.document.exception.DocumentException;
import java.io.IOException;
import java.io.InputStream;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.HttpStatus;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.DeleteObjectRequest;
import software.amazon.awssdk.services.s3.model.PutObjectRequest;

class S3DocumentObjectStoreImplTest {
    @Test void courseVersionCleanupAllowsOnlyAnExactOperationOrLegacyArtifactPrefix() {
        var client = mock(S3Client.class); var store = new S3DocumentObjectStoreImpl(client, BUCKET);
        String root = "a".repeat(24) + "/" + "b".repeat(24) + "/doc-one/";
        String prefix = "course-versions/v1/" + root + "vop-" + "c".repeat(64) + "/";
        org.mockito.Mockito.when(client.listObjectsV2(any(software.amazon.awssdk.services.s3.model.ListObjectsV2Request.class)))
                .thenReturn(software.amazon.awssdk.services.s3.model.ListObjectsV2Response.builder().build());
        assertEquals(true, store.removePrefix(prefix)); assertEquals(true, store.removePrefix(root + "1.pdf.processing/"));
        org.mockito.Mockito.when(client.getBucketVersioning(org.mockito.ArgumentMatchers
                .<java.util.function.Consumer<software.amazon.awssdk.services.s3.model.GetBucketVersioningRequest.Builder>>any()))
                .thenReturn(software.amazon.awssdk.services.s3.model.GetBucketVersioningResponse.builder().build())
                .thenReturn(software.amazon.awssdk.services.s3.model.GetBucketVersioningResponse.builder().status("Enabled").build());
        assertEquals(true, store.removeCourseSources("a".repeat(24), "b".repeat(24), "doc-one"));
        assertThrows(IllegalStateException.class, () ->
                store.removeCourseSources("a".repeat(24), "b".repeat(24), "doc-one"));
        assertThrows(IllegalArgumentException.class, () ->
                store.removeCourseSources("a".repeat(24), "b".repeat(24), "../doc-one"));
        for (String unsafe : java.util.List.of("course-versions/v1/" + root, root, root + "1.pdf", prefix + "../"))
            assertThrows(IllegalArgumentException.class, () -> store.removePrefix(unsafe));
        store.put(prefix + "source.pdf", PDF);
        var request = ArgumentCaptor.forClass(PutObjectRequest.class); verify(client).putObject(request.capture(), any(RequestBody.class));
        assertEquals(java.time.Duration.ofSeconds(60), request.getValue().overrideConfiguration().orElseThrow().apiCallTimeout().orElseThrow());
    }
    private static final String BUCKET = "private-documents";
    private static final String KEY = "tenant/course/document/1.pdf";
    private static final byte[] PDF = {0x25, 0x50, 0x44, 0x46, 0x2D, 0x00, (byte) 0xFF, 0x12, 0x34};

    @Test
    void writesPdfToConfiguredBucketWithPdfMime() throws IOException {
        S3Client client = mock(S3Client.class);
        S3DocumentObjectStoreImpl store = new S3DocumentObjectStoreImpl(client, BUCKET);
        store.put(KEY, PDF);
        ArgumentCaptor<PutObjectRequest> request = ArgumentCaptor.forClass(PutObjectRequest.class);
        ArgumentCaptor<RequestBody> body = ArgumentCaptor.forClass(RequestBody.class);
        verify(client).putObject(request.capture(), body.capture());
        assertEquals(BUCKET, request.getValue().bucket());
        assertEquals(KEY, request.getValue().key());
        assertEquals(DocumentContract.PDF_MIME, request.getValue().contentType());
        try (InputStream payload = body.getValue().contentStreamProvider().newStream()) {
            assertArrayEquals(PDF, payload.readAllBytes());
        }
    }

    @Test
    void removesOnlySpecifiedObject() {
        S3Client client = mock(S3Client.class);
        S3DocumentObjectStoreImpl store = new S3DocumentObjectStoreImpl(client, BUCKET);
        store.remove(KEY);
        ArgumentCaptor<DeleteObjectRequest> request = ArgumentCaptor.forClass(DeleteObjectRequest.class);
        verify(client).deleteObject(request.capture());
        assertEquals(BUCKET, request.getValue().bucket());
        assertEquals(KEY, request.getValue().key());
    }

    @Test
    void mapsPutAndDeleteFailuresToUnavailable() {
        S3Client client = mock(S3Client.class);
        S3DocumentObjectStoreImpl store = new S3DocumentObjectStoreImpl(client, BUCKET);
        doThrow(new IllegalStateException("storage down")).when(client)
                .putObject(any(PutObjectRequest.class), any(RequestBody.class));
        DocumentException putError = assertThrows(DocumentException.class, () -> store.put(KEY, PDF));
        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, putError.status());
        doThrow(new IllegalStateException("storage down")).when(client).deleteObject(any(DeleteObjectRequest.class));
        DocumentException deleteError = assertThrows(DocumentException.class, () -> store.remove(KEY));
        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, deleteError.status());
    }

    @Test void extractionReadClassifiesConnectionFailureWithoutExposingCauseOrChangingPublicError() {
        S3Client client = mock(S3Client.class);
        var store = new S3DocumentObjectStoreImpl(client, BUCKET);
        var cause = software.amazon.awssdk.core.exception.SdkClientException.builder()
                .message("synthetic connection failure").cause(new java.net.ConnectException("unavailable")).build();
        doThrow(cause).when(client).getObject(any(software.amazon.awssdk.services.s3.model.GetObjectRequest.class));
        DocumentException error = assertThrows(DocumentException.class, () -> store.get(KEY, PDF.length, 1024));
        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, error.status());
        assertEquals("DOCUMENT_STORAGE_UNAVAILABLE", error.code());
        assertEquals(java.net.ConnectException.class, error.getCause().getClass());
        assertEquals("Storage connection unavailable", error.getCause().getMessage());
        assertEquals(null, error.getCause().getCause());
    }

    @Test void extractionReadClassifiesRealLoopbackConnectionRefusal() throws IOException {
        int port;
        try (var socket = new java.net.ServerSocket(0, 1, java.net.InetAddress.getLoopbackAddress())) {
            port = socket.getLocalPort();
        }
        var endpoint = java.net.URI.create("http://127.0.0.1:" + port);
        try (S3Client client = S3Client.builder().endpointOverride(endpoint)
                .credentialsProvider(software.amazon.awssdk.auth.credentials.AnonymousCredentialsProvider.create())
                .region(software.amazon.awssdk.regions.Region.US_EAST_1)
                .serviceConfiguration(software.amazon.awssdk.services.s3.S3Configuration.builder().pathStyleAccessEnabled(true).build())
                .overrideConfiguration(c -> c.apiCallTimeout(java.time.Duration.ofSeconds(5))
                        .retryPolicy(software.amazon.awssdk.core.retry.RetryPolicy.none()))
                .build()) {
            var store = new S3DocumentObjectStoreImpl(client, BUCKET);
            DocumentException error = assertThrows(DocumentException.class, () -> store.get(KEY, PDF.length, 1024));
            assertEquals(HttpStatus.SERVICE_UNAVAILABLE, error.status());
            assertEquals(java.net.ConnectException.class, error.getCause().getClass());
            assertEquals("Storage connection unavailable", error.getCause().getMessage());
        }
    }

    @Test void extractionReadClassifiesTransientS3ServiceFailureWithoutExposingResponse() {
        S3Client client = mock(S3Client.class);
        var store = new S3DocumentObjectStoreImpl(client, BUCKET);
        var unavailable = software.amazon.awssdk.services.s3.model.S3Exception.builder()
                .statusCode(503).message("synthetic service unavailable").build();
        doThrow(unavailable).when(client).getObject(any(software.amazon.awssdk.services.s3.model.GetObjectRequest.class));

        DocumentException error = assertThrows(DocumentException.class, () -> store.get(KEY, PDF.length, 1024));

        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, error.status());
        assertEquals("DOCUMENT_STORAGE_UNAVAILABLE", error.code());
        assertEquals(java.net.ConnectException.class, error.getCause().getClass());
        assertEquals("Storage connection unavailable", error.getCause().getMessage());
    }

    @Test void extractionReadDoesNotClassifyMissingObjectAsConnectionFailure() {
        S3Client client = mock(S3Client.class);
        var store = new S3DocumentObjectStoreImpl(client, BUCKET);
        var missing = software.amazon.awssdk.services.s3.model.S3Exception.builder().statusCode(404).message("synthetic missing").build();
        doThrow(missing).when(client).getObject(any(software.amazon.awssdk.services.s3.model.GetObjectRequest.class));
        DocumentException error = assertThrows(DocumentException.class, () -> store.get(KEY, PDF.length, 1024));
        assertEquals("DOCUMENT_STORAGE_UNAVAILABLE", error.code());
        assertEquals(null, error.getCause());
    }

    @Test void privateReadsAreBoundedAndPrefixCleanupCannotTargetCourseOrBucketRoot() {
        S3Client client = mock(S3Client.class);
        var store = new S3DocumentObjectStoreImpl(client, BUCKET);
        org.mockito.Mockito.when(client.getObject(any(software.amazon.awssdk.services.s3.model.GetObjectRequest.class)))
                .thenReturn(new software.amazon.awssdk.core.ResponseInputStream<>(software.amazon.awssdk.services.s3.model.GetObjectResponse.builder().build(),
                        new java.io.ByteArrayInputStream(PDF)));
        assertThrows(DocumentException.class, () -> store.read(KEY, 4));
        assertThrows(IllegalArgumentException.class, () -> store.removePrefix(""));
        assertThrows(IllegalArgumentException.class, () -> store.removePrefix("tenant/course/"));
        verify(client, org.mockito.Mockito.never()).listObjectsV2(any(software.amazon.awssdk.services.s3.model.ListObjectsV2Request.class));
    }

    @Test void prefixCleanupUsesBoundedBatchAndWaitsForEmptyRecheck() {
        S3Client client = mock(S3Client.class); var store = new S3DocumentObjectStoreImpl(client, BUCKET);
        String prefix = "personal/v1/" + "a".repeat(24) + "/" + "b".repeat(24) + "/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee/";
        org.mockito.Mockito.when(client.listObjectsV2(any(software.amazon.awssdk.services.s3.model.ListObjectsV2Request.class)))
                .thenReturn(software.amazon.awssdk.services.s3.model.ListObjectsV2Response.builder()
                    .contents(software.amazon.awssdk.services.s3.model.S3Object.builder().key(prefix + "source.pdf").build()).build())
                .thenReturn(software.amazon.awssdk.services.s3.model.ListObjectsV2Response.builder().build());
        org.mockito.Mockito.when(client.deleteObjects(any(software.amazon.awssdk.services.s3.model.DeleteObjectsRequest.class)))
                .thenReturn(software.amazon.awssdk.services.s3.model.DeleteObjectsResponse.builder().build());
        assertEquals(false, store.removePrefix(prefix)); assertEquals(true, store.removePrefix(prefix));
        var deletion = ArgumentCaptor.forClass(software.amazon.awssdk.services.s3.model.DeleteObjectsRequest.class);
        verify(client).deleteObjects(deletion.capture()); assertEquals(prefix + "source.pdf", deletion.getValue().delete().objects().get(0).key());
    }
}
