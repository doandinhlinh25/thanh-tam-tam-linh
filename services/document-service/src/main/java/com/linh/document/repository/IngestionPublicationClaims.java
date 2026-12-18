package com.linh.document.repository;

import com.mongodb.ReadConcern;
import com.mongodb.WriteConcern;
import com.mongodb.client.model.FindOneAndUpdateOptions;
import com.mongodb.client.model.ReturnDocument;
import java.util.List;
import java.util.Optional;
import org.bson.Document;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.stereotype.Repository;

/** Claim nội bộ cho publication intent; không xác nhận Redis đã lưu sự kiện. */
@Repository
public class IngestionPublicationClaims {
    private final MongoTemplate mongo;

    /** @param mongo Document MongoDB */
    public IngestionPublicationClaims(MongoTemplate mongo) {
        this.mongo = mongo;
    }

    /**
     * Claim một intent PENDING theo đồng hồ MongoDB; claim hết hạn cần reconciliation.
     * @param jobId logical job
     * @param tenantId tenant sở hữu
     * @param documentId document sở hữu
     * @param version phiên bản document
     * @param token token claim ổn định của caller
     * @param leaseMillis thời hạn claim
     * @return intent đã claim, nếu đủ điều kiện
     */
    public Optional<Document> claim(String jobId, String tenantId, String documentId,
            int version, String token, long leaseMillis) {
        if (!valid(jobId, tenantId, documentId, version, token, leaseMillis)) {
            throw new IllegalArgumentException("Invalid publication claim");
        }
        Document filter = new Document("_id", jobId).append("tenantId", tenantId)
                .append("documentId", documentId).append("documentVersion", version)
                .append("state", "PENDING");
        Document values = new Document("state", "CLAIMED").append("claimToken", token)
                .append("leaseUntil", new Document("$dateAdd", new Document("startDate", "$$NOW")
                        .append("unit", "millisecond").append("amount", leaseMillis)))
                .append("updatedAt", "$$NOW");
        return Optional.ofNullable(mongo.getCollection(DocumentsRepository.INGESTION_INTENTS)
                .withWriteConcern(WriteConcern.MAJORITY).findOneAndUpdate(filter, List.of(new Document("$set", values)),
                        new FindOneAndUpdateOptions().returnDocument(ReturnDocument.AFTER)));
    }

    /**
     * Ghi nhận kết quả publish chưa được xác nhận; token cũ không thay đổi claim mới.
     * @param jobId logical job
     * @param token token claim
     * @return true nếu claim hiện tại đã được chuyển sang reconciliation
     */
    public boolean markUncertain(String jobId, String token) {
        Document filter = new Document("_id", jobId).append("claimToken", token).append("state", "CLAIMED");
        Document update = new Document("$set", new Document("state", "RECONCILIATION_REQUIRED"))
                .append("$currentDate", new Document("updatedAt", true));
        var result = mongo.getCollection(DocumentsRepository.INGESTION_INTENTS)
                .withWriteConcern(WriteConcern.MAJORITY).updateOne(filter, update);
        return result.wasAcknowledged() && result.getModifiedCount() == 1;
    }

    /**
     * Đưa claim đã hết hạn vào reconciliation; không giả định Redis chưa nhận sự kiện.
     * @param jobId logical job cần đối soát
     * @return true nếu claim hết hạn đã được đánh dấu
     */
    public boolean markExpiredUncertain(String jobId) {
        if (jobId == null || jobId.isBlank()) throw new IllegalArgumentException("Job identity required");
        Document filter = new Document("_id", jobId).append("state", "CLAIMED")
                .append("$expr", new Document("$lte", List.of("$leaseUntil", "$$NOW")));
        var result = mongo.getCollection(DocumentsRepository.INGESTION_INTENTS).withWriteConcern(WriteConcern.MAJORITY).updateOne(filter,
                List.of(new Document("$set", new Document("state", "RECONCILIATION_REQUIRED")
                        .append("updatedAt", "$$NOW"))));
        return result.wasAcknowledged() && result.getModifiedCount() == 1;
    }

    /**
     * Cấp quyền đối soát intent có kết quả publish chưa chắc chắn, không thực hiện replay.
     * @param jobId logical job
     * @param tenantId tenant sở hữu
     * @param documentId document sở hữu
     * @param version phiên bản document
     * @param token token đối soát của caller
     * @param leaseMillis thời hạn claim đối soát
     * @return intent đã claim hoặc rỗng nếu claim khác còn hiệu lực
     */
    public Optional<Document> claimRecovery(String jobId, String tenantId, String documentId,
            int version, String token, long leaseMillis) {
        if (!valid(jobId, tenantId, documentId, version, token, leaseMillis)) {
            throw new IllegalArgumentException("Invalid recovery claim");
        }
        Document filter = new Document("_id", jobId).append("tenantId", tenantId)
                .append("documentId", documentId).append("documentVersion", version)
                .append("state", "RECONCILIATION_REQUIRED")
                .append("$or", List.of(new Document("recoveryLeaseUntil", new Document("$exists", false)),
                        new Document("$expr", new Document("$lte", List.of("$recoveryLeaseUntil", "$$NOW")))));
        Document fields = new Document("recoveryClaimToken", token)
                .append("recoveryLeaseUntil", new Document("$dateAdd", new Document("startDate", "$$NOW")
                        .append("unit", "millisecond").append("amount", leaseMillis)))
                .append("updatedAt", "$$NOW");
        return Optional.ofNullable(mongo.getCollection(DocumentsRepository.INGESTION_INTENTS)
                .withWriteConcern(WriteConcern.MAJORITY).findOneAndUpdate(filter, List.of(new Document("$set", fields)),
                        new FindOneAndUpdateOptions().returnDocument(ReturnDocument.AFTER)));
    }

    /**
     * Gia hạn claim đối soát còn hiệu lực của đúng tenant và owner.
     * @param jobId logical job
     * @param tenantId tenant sở hữu
     * @param documentId document sở hữu
     * @param version phiên bản document
     * @param token token claim đối soát
     * @param leaseMillis thời hạn claim mới
     * @return true nếu claim hiện hành được gia hạn
     */
    public boolean renewRecovery(String jobId, String tenantId, String documentId,
            int version, String token, long leaseMillis) {
        if (!valid(jobId, tenantId, documentId, version, token, leaseMillis)) {
            throw new IllegalArgumentException("Invalid recovery claim");
        }
        Document filter = new Document("_id", jobId).append("tenantId", tenantId)
                .append("documentId", documentId).append("documentVersion", version)
                .append("state", "RECONCILIATION_REQUIRED").append("recoveryClaimToken", token)
                .append("$expr", new Document("$gt", List.of("$recoveryLeaseUntil", "$$NOW")));
        Document fields = new Document("recoveryLeaseUntil", new Document("$dateAdd",
                new Document("startDate", "$$NOW").append("unit", "millisecond").append("amount", leaseMillis)))
                .append("updatedAt", "$$NOW");
        var result = mongo.getCollection(DocumentsRepository.INGESTION_INTENTS).withWriteConcern(WriteConcern.MAJORITY).updateOne(filter,
                List.of(new Document("$set", fields)));
        return result.wasAcknowledged() && result.getMatchedCount() == 1;
    }

    /**
     * Ghi nhận publication đã có bằng chứng durability, chỉ khi claim chưa hết hạn.
     * @param jobId logical job và publication identity
     * @param tenantId tenant sở hữu
     * @param documentId document sở hữu
     * @param version phiên bản document
     * @param token token claim publication
     * @return true nếu claim hiện hành được xác nhận
     */
    public boolean confirm(String jobId, String tenantId, String documentId, int version, String token) {
        if (!valid(jobId, tenantId, documentId, version, token, 1)) {
            throw new IllegalArgumentException("Invalid publication confirmation");
        }
        Document filter = new Document("_id", jobId).append("jobId", jobId).append("tenantId", tenantId)
                .append("documentId", documentId).append("documentVersion", version)
                .append("state", "CLAIMED").append("claimToken", token)
                .append("$expr", new Document("$gt", List.of("$leaseUntil", "$$NOW")));
        Document update = new Document("$set", new Document("state", "CONFIRMED"))
                .append("$currentDate", new Document("confirmedAt", true).append("updatedAt", true));
        var result = mongo.getCollection(DocumentsRepository.INGESTION_INTENTS)
                .withWriteConcern(WriteConcern.MAJORITY).updateOne(filter, update);
        return result.wasAcknowledged() && result.getModifiedCount() == 1;
    }

    /**
     * Kiểm tra confirmation bền vững cho đúng publication claim, không suy ra rollback khi không thấy.
     * @param jobId logical job và publication identity
     * @param tenantId tenant sở hữu
     * @param documentId document sở hữu
     * @param version phiên bản document
     * @param token token claim publication
     * @return true nếu đã quan sát confirmation bằng majority read
     */
    public boolean isConfirmed(String jobId, String tenantId, String documentId, int version, String token) {
        if (!valid(jobId, tenantId, documentId, version, token, 1)) {
            throw new IllegalArgumentException("Invalid publication confirmation");
        }
        Document filter = new Document("_id", jobId).append("jobId", jobId).append("tenantId", tenantId)
                .append("documentId", documentId).append("documentVersion", version)
                .append("state", "CONFIRMED").append("claimToken", token);
        return mongo.getCollection(DocumentsRepository.INGESTION_INTENTS)
                .withReadConcern(ReadConcern.MAJORITY).find(filter).first() != null;
    }

    /**
     * Xác minh publication identity đã được xác nhận bền vững để hỗ trợ upload idempotency sau restart.
     * @param jobId logical publication identity
     * @param tenantId tenant sở hữu
     * @param documentId document sở hữu
     * @param version phiên bản document
     * @return true nếu durable intent đã xác nhận cho đúng business identity
     */
    public boolean isConfirmed(String jobId, String tenantId, String documentId, int version) {
        if (jobId == null || jobId.isBlank() || tenantId == null || tenantId.isBlank()
                || documentId == null || documentId.isBlank() || version <= 0) {
            throw new IllegalArgumentException("Invalid publication identity");
        }
        Document filter = new Document("_id", jobId).append("jobId", jobId).append("tenantId", tenantId)
                .append("documentId", documentId).append("documentVersion", version).append("state", "CONFIRMED");
        return mongo.getCollection(DocumentsRepository.INGESTION_INTENTS)
                .withReadConcern(ReadConcern.MAJORITY).find(filter).first() != null;
    }

    private boolean valid(String job, String tenant, String document, int version, String token, long lease) {
        return job != null && !job.isBlank() && tenant != null && !tenant.isBlank()
                && document != null && !document.isBlank() && version > 0
                && token != null && !token.isBlank() && lease > 0;
    }
}
