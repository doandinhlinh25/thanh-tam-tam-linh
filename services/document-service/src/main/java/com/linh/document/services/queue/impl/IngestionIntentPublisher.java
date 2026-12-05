package com.linh.document.services.queue.impl;

import com.linh.document.entity.Documents;
import com.linh.document.repository.ExtractionAttemptsRepository;
import com.linh.document.repository.IngestionPublicationClaims;
import com.linh.document.services.queue.IIngestionQueue;
import com.linh.document.utils.IngestionJobIds;
import java.util.UUID;
import org.springframework.stereotype.Service;

/** Publish intent đã đăng ký; kết quả Redis phải được reconciliation trước khi xác nhận. */
@Service
public class IngestionIntentPublisher {
    private final ExtractionAttemptsRepository attempts;
    private final IngestionPublicationClaims claims;
    private final IIngestionQueue queue;

    /**
     * @param attempts kho registration
     * @param claims kho claim intent
     * @param queue Redis producer
     */
    public IngestionIntentPublisher(ExtractionAttemptsRepository attempts,
            IngestionPublicationClaims claims, IIngestionQueue queue) {
        this.attempts = attempts;
        this.claims = claims;
        this.queue = queue;
    }

    /**
     * Publish một intent đã xác minh; caller phải xử lý trạng thái chưa xác định.
     * @param document document đã lưu
     * @param leaseMillis thời hạn claim theo đồng hồ database
     * @return true nếu đã gửi; false nếu intent đang được xử lý
     */
    public boolean publish(Documents document, long leaseMillis) {
        String jobId = IngestionJobIds.forDocument(document);
        requireRegistration(document, jobId);
        String token = UUID.randomUUID().toString();
        if (claims.claim(jobId, document.tenantId(), document.documentId(), document.documentVersion(),
                token, leaseMillis).isEmpty()) return false;
        try {
            queue.enqueue(document);
        } catch (RuntimeException error) {
            claims.markUncertain(jobId, token);
            throw error;
        }
        if (!claims.markUncertain(jobId, token)) {
            throw new IllegalStateException("Publication state requires reconciliation");
        }
        return true;
    }

    /**
     * Giành claim để đối soát publication chưa xác định; không thực hiện replay.
     * @param document document đã lưu
     * @param recoveryToken token ổn định của caller cho claim đối soát
     * @param leaseMillis thời hạn claim
     * @return true nếu đã giành được claim
     */
    public boolean claimForReconciliation(Documents document, String recoveryToken, long leaseMillis) {
        String jobId = IngestionJobIds.forDocument(document);
        requireRegistration(document, jobId);
        return claims.claimRecovery(jobId, document.tenantId(), document.documentId(),
                document.documentVersion(), recoveryToken, leaseMillis).isPresent();
    }

    private void requireRegistration(Documents document, String jobId) {
        var registration = attempts.findVerified(document.tenantId(), document.documentId(),
                document.documentVersion(), jobId).orElseThrow(
                        () -> new IllegalStateException("Extraction registration not verified"));
        if (!"D03_REGISTERED".equals(registration.getString("registration"))) {
            throw new IllegalStateException("Extraction registration provenance not verified");
        }
    }
}
