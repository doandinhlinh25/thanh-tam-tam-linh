package com.linh.document.constants;

/** Các tên cố định cho tải lên, lưu trữ và sự kiện do Document Service quản lý. */
public final class DocumentContract {
    public static final String UPLOAD_PATH = "/api/v1/courses/{courseId}/documents";
    public static final String COURSE_ID_VARIABLE = "courseId";
    public static final String UPLOAD_PREFIX = "/api/v1/courses/";
    public static final String UPLOAD_SUFFIX = "/documents";
    public static final String FILE_FIELD = "file";
    public static final String IDEMPOTENCY_HEADER = "Idempotency-Key";
    public static final String UPLOADER_ATTRIBUTE = "authorizedUploader";
    public static final String PDF_MIME = "application/pdf";
    public static final String PDF_MAGIC = "%PDF-";
    public static final String PDF_EXTENSION = ".pdf";
    public static final String UPLOADED = "UPLOADED";
    public static final String QUEUED = "QUEUED";
    public static final String PROCESSING = "PROCESSING";
    public static final String FAILED = "FAILED";
    public static final String DELETING = "DELETING";
    public static final String DELETED = "DELETED";
    public static final String SKIPPED = "SKIPPED";
    public static final String STALE_DOCUMENT_VERSION = "STALE_DOCUMENT_VERSION";
    public static final String DOCUMENT_DELETED = "DOCUMENT_DELETED";
    public static final String AUDIT_DECISION_SKIP_ACK = "SKIP_ACK";
    public static final String AUDIT_DECISION_QUARANTINE = "QUARANTINE";
    public static final String TENANT_MISMATCH = "TENANT_MISMATCH";
    public static final String COURSE_SCOPE = "COURSE";
    public static final String INGEST_EVENT = "document.ingest.requested";
    public static final String INGEST_STREAM = "document-ingestion";
    public static final String INGEST_DLQ_STREAM = "document-ingestion-dlq";
    public static final String RETRY_EXHAUSTED = "DOCUMENT_INGESTION_RETRY_EXHAUSTED";
    public static final String JOB_PREFIX = "ingest";
    public static final String VERSION_PREFIX = "v";
    public static final int EVENT_VERSION = 1;
    public static final int INITIAL_DOCUMENT_VERSION = 1;
    public static final int MAX_KEY_LENGTH = 128;
    public static final int MAX_FILE_NAME_LENGTH = 512;
    public static final String SHA256_HEX_PATTERN = "[0-9a-fA-F]{64}";
    public static final String NON_BLANK_PATTERN = ".*\\S.*";

    private DocumentContract() {
    }
}
