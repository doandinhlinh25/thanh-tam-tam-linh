package com.linh.document.repository;

import jakarta.annotation.PostConstruct;
import java.util.Optional;
import org.bson.Document;
import org.springframework.data.domain.Sort;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.index.Index;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.stereotype.Repository;

/** Kho nội bộ cho ledger extraction; không suy ra message mới từ việc thiếu bản ghi. */
@Repository
public class ExtractionAttemptsRepository {
    /** Collection lưu quyền sở hữu và lịch sử extraction theo logical job. */
    public static final String COLLECTION = "extraction_message_attempts";
    private final MongoTemplate mongo;

    /** @param mongo kết nối Document MongoDB */
    public ExtractionAttemptsRepository(MongoTemplate mongo) {
        this.mongo = mongo;
    }

    /** Tạo index idempotent bảo vệ logical job và reservation hiện hành. */
    @PostConstruct
    public void initializeIndexes() {
        mongo.indexOps(COLLECTION).ensureIndex(new Index().on("tenantId", Sort.Direction.ASC)
                .on("documentId", Sort.Direction.ASC).on("documentVersion", Sort.Direction.ASC)
                .unique().named("extraction_logical_job"));
        mongo.indexOps(COLLECTION).ensureIndex(new Index().on("reservationId", Sort.Direction.ASC)
                .unique().sparse().named("extraction_reservation_identity"));
    }

    /**
     * Tìm ledger theo đủ định danh để reconciliation; không tạo attempt nếu không tìm thấy.
     *
     * @param tenantId tenant được xác minh
     * @param documentId document được xác minh
     * @param version phiên bản document
     * @param jobId logical job
     * @return ledger hiện có hoặc rỗng nếu lịch sử chưa được xác minh
     */
    public Optional<Document> findVerified(String tenantId, String documentId, int version, String jobId) {
        if (!validIdentity(tenantId, documentId, version, jobId)) {
            throw new IllegalArgumentException("Invalid extraction attempt identity");
        }
        Query query = new Query(Criteria.where("_id").is(jobId).and("tenantId").is(tenantId)
                .and("documentId").is(documentId).and("documentVersion").is(version));
        return Optional.ofNullable(mongo.findOne(query, Document.class, COLLECTION));
    }

    private boolean validIdentity(String tenantId, String documentId, int version, String jobId) {
        return tenantId != null && !tenantId.isBlank() && documentId != null && !documentId.isBlank()
                && version > 0 && jobId != null && !jobId.isBlank();
    }
}
