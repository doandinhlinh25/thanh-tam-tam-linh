package com.linh.document.repository;

import com.mongodb.MongoWriteException;
import com.mongodb.ReadConcern;
import com.mongodb.WriteConcern;
import java.util.Date;
import org.bson.Document;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.stereotype.Repository;

/** Quan sát source message bền vững; observation không cho phép ACK. */
@Repository
public class ExtractionMessageAuditRepository {
    private static final String COLLECTION = "extraction_message_audit";
    private static final String NAMESPACE = "document-service";
    private final MongoTemplate mongo;

    /** @param mongo Document database */
    public ExtractionMessageAuditRepository(MongoTemplate mongo) { this.mongo = mongo; }

    /**
     * Ghi observation bất biến; identity trùng với business khác bị từ chối.
     * @param stream source stream
     * @param group source group
     * @param messageId source message ID
     * @param tenant tenant được khai báo trong message
     * @param document document được khai báo
     * @param version phiên bản được khai báo
     * @param job logical job được khai báo
     */
    public void observe(String stream, String group, String messageId, String tenant, String document, int version, String job) {
        observeInNamespace(NAMESPACE, stream, group, messageId, tenant, document, version, job);
    }

    /**
     * Ghi nhận trạng thái document quan sát bằng majority read, không tạo quyết định terminal.
     * @param stream source stream
     * @param group consumer group
     * @param messageId source message
     * @param tenant tenant khai báo
     * @param document document khai báo
     * @param version phiên bản khai báo
     * @param job logical job
     */
    public void classifyDocument(String stream, String group, String messageId, String tenant,
            String document, int version, String job) {
        Document actual = mongo.getCollection(DocumentsRepository.DOCUMENTS).withReadConcern(ReadConcern.MAJORITY)
                .find(new Document("_id", document)).first();
        String classification = "DOCUMENT_MISSING";
        String verified = "UNVERIFIED";
        if (actual != null) {
            String actualTenant = actual.getString("tenantId");
            Object actualVersion = actual.get("documentVersion");
            String status = actual.getString("status");
            if (actualTenant == null || actualTenant.isBlank()) {
                classification = "DOCUMENT_STATE_UNKNOWN";
            } else if (!actualTenant.equals(tenant)) {
                classification = "TENANT_MISMATCH";
                verified = "VERIFIED";
            } else if (!(actualVersion instanceof Number)) {
                classification = "DOCUMENT_STATE_UNKNOWN";
            } else if (((Number) actualVersion).longValue() > version) {
                classification = "STALE_DOCUMENT_VERSION";
                verified = "VERIFIED";
            } else if (((Number) actualVersion).longValue() < version) {
                classification = "FUTURE_DOCUMENT_VERSION";
            } else if ("DELETED".equals(status)) {
                classification = "DOCUMENT_DELETED";
                verified = "VERIFIED";
            } else if ("DELETING".equals(status)) {
                classification = "DOCUMENT_DELETING";
                verified = "VERIFIED";
            } else if ("QUEUED".equals(status) || "PROCESSING".equals(status) || "UPLOADED".equals(status)) {
                classification = "DOCUMENT_PRESENT";
                verified = "VERIFIED";
            } else {
                classification = "DOCUMENT_STATE_UNKNOWN";
            }
        }
        Document id = new Document("stream", stream).append("group", group).append("messageId", messageId);
        Document filter = new Document("_id", id).append("tenantId", tenant).append("documentId", document)
                .append("documentVersion", version).append("jobId", job).append("decision", "OBSERVED");
        Document observation = new Document("classification", classification).append("verification", verified);
        Document update = new Document("$addToSet", new Document("classifications", observation))
                .append("$set", new Document("classification", classification).append("verification", verified))
                .append("$currentDate", new Document("classificationObservedAt", true));
        mongo.getCollection(COLLECTION).withWriteConcern(WriteConcern.MAJORITY).updateOne(filter, update);
    }

    /**
     * Ghi observation ledger đã trích xuất, không tạo quyết định terminal hoặc ACK.
     * @param stream source stream
     * @param group consumer group
     * @param messageId message identity
     * @param tenant tenant khai báo
     * @param document document khai báo
     * @param version phiên bản khai báo
     * @param job logical job
     */
    public void observeTerminalRedelivery(String stream, String group, String messageId, String tenant,
            String document, int version, String job) {
        Document id = new Document("stream", stream).append("group", group).append("messageId", messageId);
        Document filter = new Document("_id", id).append("tenantId", tenant).append("documentId", document)
                .append("documentVersion", version).append("jobId", job).append("decision", "OBSERVED");
        filter.append("classification", "DOCUMENT_PRESENT");
        Document observation = new Document("classification", "TERMINAL_REDELIVERY").append("verification", "VERIFIED");
        Document update = new Document("$addToSet", new Document("classifications", observation))
                .append("$set", observation).append("$currentDate", new Document("classificationObservedAt", true));
        mongo.getCollection(COLLECTION).withWriteConcern(WriteConcern.MAJORITY).updateOne(filter, update);
    }

    /**
     * Ghi nhận message sai định dạng với metadata nguồn tối thiểu, không lưu payload.
     * @param stream source stream
     * @param group consumer group
     * @param messageId message identity
     */
    public void observeMalformed(String stream, String group, String messageId) {
        if (stream == null || stream.isBlank() || group == null || group.isBlank()
                || messageId == null || messageId.isBlank()) throw new IllegalArgumentException("Invalid source identity");
        Document id = new Document("stream", stream).append("group", group).append("messageId", messageId);
        Document observation = new Document("_id", id).append("namespace", NAMESPACE).append("decision", "OBSERVED")
                .append("classification", "MALFORMED").append("verification", "UNVERIFIED").append("observedAt", new Date());
        try {
            mongo.getCollection(COLLECTION).withWriteConcern(WriteConcern.MAJORITY).insertOne(observation);
        } catch (MongoWriteException error) {
            if (error.getError().getCode() != 11000 || mongo.getCollection(COLLECTION).withReadConcern(ReadConcern.MAJORITY)
                    .find(new Document("_id", id).append("classification", "MALFORMED")).first() == null) throw error;
        }
    }

    /**
     * Ghi observation cho namespace cụ thể, giữ nguyên identity cũ của document-service.
     * @param namespace namespace source
     * @param stream source stream
     * @param group consumer group
     * @param messageId source message
     * @param tenant tenant được khai báo
     * @param document document được khai báo
     * @param version phiên bản được khai báo
     * @param job logical job được khai báo
     */
    public void observeInNamespace(String namespace, String stream, String group, String messageId,
            String tenant, String document, int version, String job) {
        if (namespace == null || namespace.isBlank() || stream == null || stream.isBlank()
                || group == null || group.isBlank() || messageId == null || messageId.isBlank()
                || tenant == null || tenant.isBlank() || document == null || document.isBlank()
                || version <= 0 || job == null || job.isBlank()) throw new IllegalArgumentException("Invalid audit identity");
        Document id = new Document("stream", stream).append("group", group).append("messageId", messageId);
        if (!NAMESPACE.equals(namespace)) id.append("namespace", namespace);
        Document identity = new Document("_id", id).append("tenantId", tenant).append("documentId", document)
                .append("documentVersion", version).append("jobId", job);
        Document observation = new Document(identity).append("namespace", namespace).append("decision", "OBSERVED")
                .append("verification", "UNVERIFIED").append("observedAt", new Date());
        try {
            mongo.getCollection(COLLECTION).withWriteConcern(WriteConcern.MAJORITY).insertOne(observation);
        } catch (MongoWriteException error) {
            if (error.getError().getCode() != 11000 || mongo.getCollection(COLLECTION)
                    .withReadConcern(ReadConcern.MAJORITY).find(identity).first() == null) throw error;
        }
    }
}
