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
        Document id = new Document("stream", stream).append("group", group).append("messageId", messageId);
        Document identity = new Document("_id", id).append("tenantId", tenant).append("documentId", document)
                .append("documentVersion", version).append("jobId", job);
        Document observation = new Document(identity).append("namespace", NAMESPACE).append("decision", "OBSERVED")
                .append("verification", "UNVERIFIED").append("observedAt", new Date());
        try {
            mongo.getCollection(COLLECTION).withWriteConcern(WriteConcern.MAJORITY).insertOne(observation);
        } catch (MongoWriteException error) {
            if (error.getError().getCode() != 11000 || mongo.getCollection(COLLECTION)
                    .withReadConcern(ReadConcern.MAJORITY).find(identity).first() == null) throw error;
        }
    }
}
