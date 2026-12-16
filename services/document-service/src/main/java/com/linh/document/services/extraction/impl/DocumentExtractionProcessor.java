package com.linh.document.services.extraction.impl;

import com.linh.document.repository.DocumentsRepository;
import com.linh.document.services.extraction.IPdfTextExtractor;
import com.linh.document.services.storage.IDocumentObjectStore;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import org.bson.Document;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

/** Xử lý PDF sau reservation đã được cấp, không thực hiện ACK. */
@Service
public class DocumentExtractionProcessor {
    private static final int HTTP_REQUEST_TIMEOUT = 408;
    private static final int HTTP_TOO_MANY_REQUESTS = 429;
    private static final int HTTP_SERVER_ERROR = 500;
    private final DocumentsRepository documents;
    private final ExtractionReservationService reservations;
    private final IDocumentObjectStore storage;
    private final IPdfTextExtractor extractor;
    private final ExtractionCommitService commits;
    private final long maxBytes;
    private final com.linh.document.repository.ExtractionMessageAuditRepository audits;

    /**
     * @param documents metadata repository
     * @param reservations ownership guard
     * @param storage object storage
     * @param extractor PDF extractor
     * @param commits transactional page writer
     * @param maxBytes giới hạn PDF
     * @param audits durable audit repository
     */
    public DocumentExtractionProcessor(DocumentsRepository documents, ExtractionReservationService reservations,
            IDocumentObjectStore storage, IPdfTextExtractor extractor, ExtractionCommitService commits,
            @Value("${MAX_UPLOAD_BYTES}") long maxBytes,
            com.linh.document.repository.ExtractionMessageAuditRepository audits) {
        this.documents = documents;
        this.reservations = reservations;
        this.storage = storage;
        this.extractor = extractor;
        this.commits = commits;
        this.maxBytes = maxBytes;
        this.audits = audits;
    }

    /**
     * Đọc PDF và commit pages khi quyền sở hữu hiện hành đã xác minh.
     * @param attempt reservation do worker trả về
     * @return true nếu commit đã hoàn tất
     */
    public boolean process(Document attempt) {
        String tenant = attempt.getString("tenantId");
        String documentId = attempt.getString("documentId");
        String jobId = attempt.getString("_id");
        String owner = attempt.getString("ownerId");
        String token = attempt.getString("reservationId");
        int version = attempt.getInteger("documentVersion");
        long fence = ((Number) attempt.get("fencingToken")).longValue();
        if (reservations.reconcile(tenant, documentId, version, jobId, owner, token)
                != ExtractionReservationService.ReservationResolution.CURRENT) return false;
        var document = documents.findByDocumentIdAndTenantId(documentId, tenant).orElseThrow();
        if (document.documentVersion() != version || !"PROCESSING".equals(document.status())) return false;
        byte[] content;
        try { content = storage.get(document.storageKey(), document.byteSize(), maxBytes); }
        catch (RuntimeException error) {
            String reason = transientStorageFailure(error)
                    ? "STORAGE_CONNECTION_UNAVAILABLE" : "STORAGE_UNRESOLVED";
            boolean decided = false;
            if ("STORAGE_CONNECTION_UNAVAILABLE".equals(reason)) {
                try { decided = reservations.decideStorageConnectionRetry(attempt); }
                catch (RuntimeException decisionError) { error.addSuppressed(decisionError); }
                if (!decided) terminal(attempt, "RETRY_EXHAUSTED", error);
            }
            if (!decided && !"STORAGE_CONNECTION_UNAVAILABLE".equals(reason)) record(attempt, reason, error);
            throw error;
        }
        try {
            String checksum = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(content));
            if (!checksum.equalsIgnoreCase(document.checksumSha256())) {
                IllegalStateException error = new IllegalStateException("Stored PDF checksum mismatch");
                terminal(attempt, "CHECKSUM_MISMATCH", error);
                throw error;
            }
        } catch (NoSuchAlgorithmException error) { throw new IllegalStateException(error); }
        java.util.List<com.linh.document.services.extraction.ExtractedPage> pages;
        try { pages = extractor.extract(content); }
        catch (com.linh.document.services.extraction.PdfExtractionException error) {
            String reason = com.linh.document.services.extraction.PdfExtractionException.PDF_INVALID.equals(error.errorCode())
                    ? "PDF_INVALID" : "PDF_NO_TEXT";
            terminal(attempt, reason, error);
            throw error;
        }
        try {
            if (!reservations.prepareCommit(tenant, documentId, version, jobId, owner, token, fence)) return false;
            commits.commitSourceBound(tenant, documentId, version, jobId, token, owner, fence, pages);
        }
        catch (RuntimeException error) {
            if (hasUnknownCommit(error)) {
                try {
                    var outcome = commits.reconcileCommitted(tenant, documentId, version, jobId, token, owner, fence);
                    if (outcome == ExtractionCommitService.CommitResolution.COMMITTED_ELIGIBLE) return true;
                    if (outcome == ExtractionCommitService.CommitResolution.COMMITTED_INELIGIBLE) return false;
                } catch (RuntimeException reconciliationError) { error.addSuppressed(reconciliationError); }
            }
            record(attempt, hasUnknownCommit(error) ? "COMMIT_OUTCOME_UNKNOWN" : "COMMIT_UNRESOLVED", error);
            throw error;
        }
        return true;
    }

    /** Kết quả đối soát không suy ra rollback từ absence. */
    public enum RecoveryState { COMMITTED, COMMITTED_INELIGIBLE, CURRENT_OUTCOME_UNKNOWN, SUPERSEDED_OR_INELIGIBLE, FENCED_FOR_RETRY, UNKNOWN }

    /**
     * Đối soát operation và ownership mà không gọi S3, extraction hoặc cấp attempt mới.
     * @param attempt reservation cần đối soát
     * @return trạng thái được chứng minh hoặc trạng thái chưa rõ
     */
    public RecoveryState reconcile(Document attempt) {
        String tenant = attempt.getString("tenantId");
        String document = attempt.getString("documentId");
        String job = attempt.getString("_id");
        String owner = attempt.getString("ownerId");
        String token = attempt.getString("reservationId");
        int version = attempt.getInteger("documentVersion");
        long fence = ((Number) attempt.get("fencingToken")).longValue();
        var commit = commits.reconcileCommitted(tenant, document, version, job, token, owner, fence);
        if (commit == ExtractionCommitService.CommitResolution.COMMITTED_ELIGIBLE) return RecoveryState.COMMITTED;
        if (commit == ExtractionCommitService.CommitResolution.COMMITTED_INELIGIBLE) return RecoveryState.COMMITTED_INELIGIBLE;
        var ownerState = reservations.reconcile(tenant, document, version, job, owner, token);
        if (ownerState == ExtractionReservationService.ReservationResolution.CURRENT) return RecoveryState.CURRENT_OUTCOME_UNKNOWN;
        if (ownerState == ExtractionReservationService.ReservationResolution.SUPERSEDED) return RecoveryState.SUPERSEDED_OR_INELIGIBLE;
        return RecoveryState.UNKNOWN;
    }

    /**
     * Đối soát và nếu đủ điều kiện fence atomically intent hết lease; không tự cấp attempt.
     * @param attempt reservation cần phục hồi
     * @return kết quả được chứng minh hoặc UNKNOWN
     */
    public RecoveryState recoverPrepared(Document attempt) {
        RecoveryState observed = reconcile(attempt);
        if (observed == RecoveryState.COMMITTED || observed == RecoveryState.COMMITTED_INELIGIBLE) return observed;
        boolean fenced = reservations.fenceExpiredPrepared(attempt.getString("tenantId"), attempt.getString("documentId"),
                attempt.getInteger("documentVersion"), attempt.getString("_id"), attempt.getString("ownerId"),
                attempt.getString("reservationId"), ((Number) attempt.get("fencingToken")).longValue(),
                attempt.get("reservationSource", Document.class));
        return fenced ? RecoveryState.FENCED_FOR_RETRY : RecoveryState.UNKNOWN;
    }

    private void record(Document attempt, String reason, RuntimeException error) {
        try { audits.recordUnresolved(attempt, reason); }
        catch (RuntimeException auditError) { error.addSuppressed(auditError); }
    }

    private void terminal(Document attempt, String reason, RuntimeException error) {
        try {
            if (!reservations.decideTerminalExtractionFailure(attempt, reason)) record(attempt, reason, error);
        } catch (RuntimeException decisionError) {
            error.addSuppressed(decisionError);
            record(attempt, reason, error);
        }
    }

    private boolean hasUnknownCommit(Throwable error) {
        for (Throwable current = error; current != null; current = current.getCause()) {
            if (current instanceof com.mongodb.MongoException mongoError
                    && mongoError.hasErrorLabel("UnknownTransactionCommitResult")) return true;
        }
        return false;
    }

    private boolean transientStorageFailure(Throwable error) {
        for (Throwable current = error; current != null; current = current.getCause()) {
            if (current instanceof java.net.ConnectException || current instanceof java.net.SocketException
                    || current instanceof java.net.SocketTimeoutException || current instanceof java.net.UnknownHostException
                    || current instanceof java.net.NoRouteToHostException
                    || current instanceof software.amazon.awssdk.core.exception.ApiCallTimeoutException
                    || current instanceof software.amazon.awssdk.core.exception.ApiCallAttemptTimeoutException) return true;
            if (current instanceof software.amazon.awssdk.services.s3.model.S3Exception serviceError) {
                int status = serviceError.statusCode();
                if (status == HTTP_REQUEST_TIMEOUT || status == HTTP_TOO_MANY_REQUESTS || status >= HTTP_SERVER_ERROR) return true;
            }
        }
        return false;
    }
}
