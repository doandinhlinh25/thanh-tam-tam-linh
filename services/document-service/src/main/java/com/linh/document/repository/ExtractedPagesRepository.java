package com.linh.document.repository;

import com.linh.document.services.extraction.ExtractedPage;
import jakarta.annotation.PostConstruct;
import java.time.Instant;
import java.util.List;
import org.springframework.data.domain.Sort;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.index.Index;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.data.mongodb.core.query.Update;
import org.springframework.stereotype.Repository;

/** Lưu văn bản từng trang trong cơ sở dữ liệu Document, không công bố kết quả extraction. */
@Repository
public class ExtractedPagesRepository {
    /** Collection nội bộ chứa văn bản nhạy cảm theo trang. */
    public static final String COLLECTION = "extracted_pages";
    private final MongoTemplate mongo;

    /** @param mongo kết nối MongoDB của Document Service */
    public ExtractedPagesRepository(MongoTemplate mongo) {
        this.mongo = mongo;
    }

    /** Tạo index ngăn trùng trang cho cùng tenant, tài liệu và phiên bản. */
    @PostConstruct
    public void initializeIndexes() {
        mongo.indexOps(COLLECTION).ensureIndex(new Index().on("tenantId", Sort.Direction.ASC)
                .on("documentId", Sort.Direction.ASC).on("documentVersion", Sort.Direction.ASC)
                .on("pageNumber", Sort.Direction.ASC).unique().named("extracted_page_identity"));
    }

    /**
     * Thay bộ trang bên trong transaction do caller quản lý; caller phải fencing document và job.
     *
     * @param tenantId tenant sở hữu
     * @param documentId mã tài liệu
     * @param version phiên bản tài liệu
     * @param jobId tác vụ extraction
     * @param pages trang theo thứ tự PDF gốc
     */
    public void replaceInTransaction(String tenantId, String documentId, int version,
            String jobId, List<ExtractedPage> pages) {
        replaceInTransaction(tenantId, documentId, version, jobId, jobId, pages);
    }

    /**
     * Thay bộ trang trong transaction và ghi operation identity để đối soát commit.
     * @param tenantId tenant sở hữu
     * @param documentId document sở hữu
     * @param version phiên bản document
     * @param jobId logical job
     * @param operationId định danh extraction bất biến
     * @param pages trang đã trích xuất
     */
    public void replaceInTransaction(String tenantId, String documentId, int version,
            String jobId, String operationId, List<ExtractedPage> pages) {
        if (!org.springframework.transaction.support.TransactionSynchronizationManager
                .isActualTransactionActive()) {
            throw new IllegalStateException("Extraction pages require a MongoDB transaction");
        }
        if (tenantId == null || tenantId.isBlank() || documentId == null || documentId.isBlank()
                || jobId == null || jobId.isBlank() || operationId == null || operationId.isBlank()
                || version < 1 || pages == null || pages.isEmpty()) {
            throw new IllegalArgumentException("Invalid extraction page identity");
        }
        int expected = 1;
        for (ExtractedPage page : pages) {
            if (page == null || page.pageNumber() != expected || page.text() == null) {
                throw new IllegalArgumentException("Extraction pages must be contiguous and ordered");
            }
            expected++;
        }
        Criteria scope = Criteria.where("tenantId").is(tenantId).and("documentId").is(documentId)
                .and("documentVersion").is(version);
        mongo.remove(new Query(scope), COLLECTION);
        Instant now = Instant.now();
        for (ExtractedPage page : pages) {
            Query key = new Query(Criteria.where("tenantId").is(tenantId).and("documentId").is(documentId)
                    .and("documentVersion").is(version).and("pageNumber").is(page.pageNumber()));
            Update update = new Update().set("extractedText", page.text()).set("jobId", jobId)
                    .set("extractionOperationId", operationId)
                    .set("createdAt", now).set("updatedAt", now);
            mongo.upsert(key, update, COLLECTION);
        }
    }
}
