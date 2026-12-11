package com.linh.document.services.queue.impl;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.linh.document.constants.DocumentContract;
import com.linh.document.repository.ExtractionAttemptsRepository;
import com.linh.document.repository.ExtractionMessageAuditRepository;
import com.linh.document.services.extraction.impl.ExtractionReservationService;
import com.linh.document.utils.IngestionJobIds;
import java.util.Optional;
import org.bson.Document;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

/** Điểm vào từng message, chỉ cấp reservation; chưa đọc S3, extraction hoặc ACK. */
@Service
public class RedisExtractionWorker {
    private static final int MAX_ATTEMPTS = 5;
    private final ExtractionAttemptsRepository attempts;
    private final ExtractionReservationService reservations;
    private final ObjectMapper mapper;
    private final ExtractionMessageAuditRepository audits;
    @Value("${document.extraction.lease-ms:60000}")
    private long leaseMillis = 60000;
    @Value("${document.extraction.initial-retry-delay-ms:5000}")
    private long retryDelayMillis = 5000;

    /**
     * @param attempts ledger đăng ký bền vững
     * @param reservations dịch vụ reservation và fencing
     * @param mapper bộ đọc payload
     * @param audits durable audit repository
     */
    public RedisExtractionWorker(ExtractionAttemptsRepository attempts,
            ExtractionReservationService reservations, ObjectMapper mapper, ExtractionMessageAuditRepository audits) {
        this.attempts = attempts;
        this.audits = audits;
        this.reservations = reservations;
        this.mapper = mapper;
    }

    /**
     * Kiểm tra message và cố gắng cấp reservation theo identity do caller giữ ổn định.
     * Không có trạng thái trả về nào cho phép ACK tự động.
     * @param stream source stream
     * @param group consumer group
     * @param messageId Redis stream message identity
     * @param payload event JSON
     * @param owner định danh worker
     * @param reservationId định danh bất biến do caller giữ khi đối soát
     * @return reservation nếu được cấp và xác minh; rỗng nếu chưa đủ điều kiện
     */
    public Optional<Document> reserveMessage(String stream, String group, String messageId,
            String payload, String owner, String reservationId) {
        if (!DocumentContract.INGEST_STREAM.equals(stream) || !valid(group) || !valid(messageId)
                || !valid(owner) || !valid(reservationId)) {
            throw new IllegalArgumentException("Invalid source identity");
        }
        if (!valid(payload)) {
            audits.observeMalformed(stream, group, messageId);
            throw new IllegalArgumentException("Invalid ingestion event");
        }
        JsonNode event;
        try { event = mapper.readTree(payload); }
        catch (JsonProcessingException error) {
            audits.observeMalformed(stream, group, messageId);
            throw new IllegalArgumentException("Invalid ingestion event", error);
        }
        if (event == null || !event.isObject() || !DocumentContract.INGEST_EVENT.equals(event.path("event").asText())
                || !event.path("eventVersion").isIntegralNumber()
                || event.path("eventVersion").asInt() != DocumentContract.EVENT_VERSION
                || !event.path("documentVersion").isInt()) {
            audits.observeMalformed(stream, group, messageId);
            throw new IllegalArgumentException("Invalid ingestion event");
        }
        String tenant = event.path("tenantId").asText();
        String document = event.path("documentId").asText();
        String job = event.path("jobId").asText();
        int version = event.path("documentVersion").asInt();
        if (!valid(tenant) || !valid(document) || !valid(job) || version <= 0
                || !IngestionJobIds.forIdentity(document, version).equals(job)) {
            audits.observeMalformed(stream, group, messageId);
            throw new IllegalArgumentException("Invalid logical job identity");
        }
        audits.observe(stream, group, messageId, tenant, document, version, job);
        audits.classifyDocument(stream, group, messageId, tenant, document, version, job);
        Optional<Document> registration = attempts.findVerified(tenant, document, version, job);
        if (registration.isEmpty() || !"D03_REGISTERED".equals(registration.get().getString("registration"))) {
            return Optional.empty();
        }
        String duplicate = "DUPLICATE_OUTCOME_UNKNOWN";
        if ("EXTRACTED".equals(registration.get().getString("state"))
                || "PROCESSING".equals(registration.get().getString("state"))) {
            duplicate = audits.observeDuplicate(stream, group, messageId, tenant, document, version, job);
        }
        if ("EXTRACTED".equals(registration.get().getString("state"))) {
            if ("OTHER_SOURCE_EXTRACTION_COMMITTED".equals(duplicate)) {
                audits.observeTerminalRedelivery(stream, group, messageId, tenant, document, version, job);
            }
            return Optional.empty();
        }
        Optional<Document> reservation = reservations.reserveWithSource(tenant, document, version, job, owner,
                reservationId, leaseMillis, retryDelayMillis, MAX_ATTEMPTS, stream, group, messageId);
        if (reservation.isEmpty()) return Optional.empty();
        if (reservations.reconcile(tenant, document, version, job, owner, reservationId)
                != ExtractionReservationService.ReservationResolution.CURRENT) return Optional.empty();
        return reservation;
    }

    private boolean valid(String value) {
        return value != null && !value.isBlank();
    }
}
