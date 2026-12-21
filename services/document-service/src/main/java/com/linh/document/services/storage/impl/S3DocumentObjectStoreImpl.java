package com.linh.document.services.storage.impl;

import com.linh.document.constants.DocumentContract;
import com.linh.document.exception.DocumentException;
import com.linh.document.services.storage.IDocumentObjectStore;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.DeleteObjectRequest;
import software.amazon.awssdk.services.s3.model.PutObjectRequest;
import software.amazon.awssdk.services.s3.model.GetObjectRequest;
import java.io.IOException;

/** Ghi dữ liệu PDF vào bucket riêng tương thích với S3. */
@Component
public class S3DocumentObjectStoreImpl implements IDocumentObjectStore {
    private static final String ERROR_CODE = "DOCUMENT_STORAGE_UNAVAILABLE";
    private static final String ERROR_MESSAGE = "Không thể lưu tệp PDF";
    private static final int HTTP_REQUEST_TIMEOUT = 408;
    private static final int HTTP_TOO_MANY_REQUESTS = 429;
    private static final int HTTP_SERVER_ERROR = 500;
    private final S3Client client;
    private final String bucket;

    /**
     * Cấu hình kho lưu trữ đối tượng.
     *
     * @param client ứng dụng khách tương thích với S3
     * @param bucket tên bucket riêng tư
     */
    public S3DocumentObjectStoreImpl(S3Client client, @Value("${document.s3.bucket}") String bucket) {
        this.client = client;
        this.bucket = bucket;
    }

    /** {@inheritDoc} */
    @Override
    public void put(String key, byte[] content) {
        putTyped(key, content, DocumentContract.PDF_MIME);
    }

    @Override public void putTyped(String key, byte[] content, String mediaType) {
        try {
            var requestBuilder = PutObjectRequest.builder().bucket(bucket).key(key).contentType(mediaType);
            if (key.startsWith("personal/v1/") || key.startsWith("course-versions/v1/")) requestBuilder.overrideConfiguration(c -> c.apiCallTimeout(java.time.Duration.ofSeconds(60))
                    .apiCallAttemptTimeout(java.time.Duration.ofSeconds(20)));
            PutObjectRequest request = requestBuilder.build();
            client.putObject(request, RequestBody.fromBytes(content));
        } catch (RuntimeException error) {
            throw new DocumentException(HttpStatus.SERVICE_UNAVAILABLE, ERROR_CODE, ERROR_MESSAGE);
        }
    }

    /** {@inheritDoc} */
    @Override
    public byte[] get(String key, long expectedBytes, long maxBytes) {
        if (key == null || key.isBlank() || expectedBytes <= 0 || maxBytes <= 0
                || expectedBytes > maxBytes || expectedBytes >= Integer.MAX_VALUE) {
            throw new IllegalArgumentException("Invalid stored document size");
        }
        try (var input = client.getObject(GetObjectRequest.builder().bucket(bucket).key(key).build())) {
            byte[] bytes = input.readNBytes(Math.toIntExact(expectedBytes + 1));
            if (bytes.length != expectedBytes) throw new IllegalStateException("Stored document size mismatch");
            return bytes;
        } catch (IOException | RuntimeException error) {
            DocumentException unavailable = new DocumentException(HttpStatus.SERVICE_UNAVAILABLE, ERROR_CODE, ERROR_MESSAGE);
            if (isTransientReadFailure(error)) unavailable.initCause(new java.net.ConnectException("Storage connection unavailable"));
            throw unavailable;
        }
    }

    private boolean isTransientReadFailure(Throwable error) {
        for (Throwable current = error; current != null; current = current.getCause()) {
            if (current instanceof java.net.ConnectException
                    || current instanceof java.net.SocketTimeoutException
                    || current instanceof java.net.UnknownHostException
                    || current instanceof java.net.NoRouteToHostException
                    || current instanceof java.net.SocketException
                    || current instanceof software.amazon.awssdk.core.exception.ApiCallTimeoutException
                    || current instanceof software.amazon.awssdk.core.exception.ApiCallAttemptTimeoutException) return true;
            if (current instanceof software.amazon.awssdk.services.s3.model.S3Exception serviceError) {
                int status = serviceError.statusCode();
                if (status == HTTP_REQUEST_TIMEOUT || status == HTTP_TOO_MANY_REQUESTS || status >= HTTP_SERVER_ERROR) return true;
            }
        }
        return false;
    }

    /** {@inheritDoc} */
    @Override
    public void remove(String key) {
        try {
            client.deleteObject(DeleteObjectRequest.builder().bucket(bucket).key(key)
                    .overrideConfiguration(c -> c.apiCallTimeout(java.time.Duration.ofSeconds(60)).apiCallAttemptTimeout(java.time.Duration.ofSeconds(20))).build());
        } catch (RuntimeException error) {
            throw new DocumentException(HttpStatus.SERVICE_UNAVAILABLE, ERROR_CODE, ERROR_MESSAGE);
        }
    }

    @Override
    public boolean exists(String key) {
        try {
            client.headObject(software.amazon.awssdk.services.s3.model.HeadObjectRequest.builder().bucket(bucket).key(key)
                    .overrideConfiguration(c -> c.apiCallTimeout(java.time.Duration.ofSeconds(60)).apiCallAttemptTimeout(java.time.Duration.ofSeconds(20))).build());
            return true;
        } catch (software.amazon.awssdk.services.s3.model.S3Exception error) {
            if (error.statusCode() == 404) return false;
            throw new DocumentException(HttpStatus.SERVICE_UNAVAILABLE, ERROR_CODE, "Không thể kiểm tra tệp gốc");
        } catch (RuntimeException error) {
            throw new DocumentException(HttpStatus.SERVICE_UNAVAILABLE, ERROR_CODE, "Không thể kiểm tra tệp gốc");
        }
    }

    @Override public byte[] read(String key, int maxBytes) {
        try (var stream = client.getObject(software.amazon.awssdk.services.s3.model.GetObjectRequest.builder().bucket(bucket).key(key)
                .overrideConfiguration(c -> c.apiCallTimeout(java.time.Duration.ofSeconds(60)).apiCallAttemptTimeout(java.time.Duration.ofSeconds(20))).build())) {
            byte[] bytes = stream.readNBytes(maxBytes + 1);
            if (bytes.length > maxBytes) throw new IllegalStateException("Object exceeds private read limit");
            return bytes;
        } catch (software.amazon.awssdk.services.s3.model.S3Exception error) {
            if (error.statusCode() == 404) throw new DocumentException(HttpStatus.NOT_FOUND, "DOCUMENT_SOURCE_MISSING", "Không tìm thấy tệp gốc");
            throw new DocumentException(HttpStatus.SERVICE_UNAVAILABLE, ERROR_CODE, "Không thể đọc tệp gốc");
        } catch (Exception error) { throw new DocumentException(HttpStatus.SERVICE_UNAVAILABLE, ERROR_CODE, "Không thể đọc tệp gốc"); }
    }

    @Override public boolean removePrefix(String prefix) {
        if (!prefix.matches("personal/v1/[a-f0-9]{24}/[a-f0-9]{24}/[a-f0-9-]{36}/")
                && !prefix.matches("course-versions/v1/[a-f0-9]{24}/[a-f0-9]{24}/[A-Za-z0-9_-]{1,128}/vop-[a-f0-9]{64}/")
                && !prefix.matches("[a-f0-9]{24}/[a-f0-9]{24}/[A-Za-z0-9_-]{1,128}/[1-9][0-9]{0,9}\\.pdf\\.processing/"))
            throw new IllegalArgumentException("Invalid private document cleanup prefix");
        return removeListedBatch(prefix);
    }

    @Override public boolean removeCourseSources(String tenant, String course, String document) {
        if (!tenant.matches("[a-f0-9]{24}") || !course.matches("[a-f0-9]{24}")
                || !document.matches("[A-Za-z0-9_-]{1,128}"))
            throw new IllegalArgumentException("Invalid course document identity");
        // DeleteObjects without version IDs only creates markers on versioned buckets.
        var versioning = client.getBucketVersioning(request -> request.bucket(bucket)
                .overrideConfiguration(c -> c.apiCallTimeout(java.time.Duration.ofSeconds(10))));
        if (versioning.statusAsString() != null)
            throw new IllegalStateException("Versioned storage requires explicit version cleanup");
        String root = tenant + "/" + course + "/" + document + "/";
        boolean originalsGone = removeListedBatch(root);
        boolean versionsGone = removeListedBatch("course-versions/v1/" + root);
        return originalsGone && versionsGone;
    }

    private boolean removeListedBatch(String prefix) {
        try {
            var result = client.listObjectsV2(software.amazon.awssdk.services.s3.model.ListObjectsV2Request.builder()
                    .bucket(bucket).prefix(prefix).maxKeys(1000).overrideConfiguration(c -> c.apiCallTimeout(java.time.Duration.ofSeconds(60))).build());
            if (!result.contents().isEmpty()) {
                var deleted = client.deleteObjects(software.amazon.awssdk.services.s3.model.DeleteObjectsRequest.builder().bucket(bucket)
                        .overrideConfiguration(c -> c.apiCallTimeout(java.time.Duration.ofSeconds(60)))
                        .delete(software.amazon.awssdk.services.s3.model.Delete.builder().quiet(true).objects(result.contents().stream()
                            .map(object -> software.amazon.awssdk.services.s3.model.ObjectIdentifier.builder().key(object.key()).build()).toList()).build()).build());
                if (!deleted.errors().isEmpty()) throw new IllegalStateException("Private prefix cleanup not confirmed");
            }
            // Recheck next tick after the last batch too; failed deletes never acknowledge completion.
            return result.contents().isEmpty();
        } catch (RuntimeException error) { throw new DocumentException(HttpStatus.SERVICE_UNAVAILABLE, ERROR_CODE, "Chưa thể xóa dữ liệu tệp"); }
    }
}
