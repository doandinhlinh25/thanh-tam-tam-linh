package com.linh.document.repository;

import com.linh.document.constants.DocumentContract;
import com.linh.document.entity.Documents;
import com.linh.document.utils.IngestionJobIds;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.transaction.annotation.Transactional;

/** Truy vấn và ghi tài liệu cùng tác vụ xử lý dữ liệu bằng Spring Data JPA. */
public interface DocumentsRepository extends JpaRepository<Documents, String> {
    String INSERT_DOCUMENT = """
            INSERT INTO documents (document_id, tenant_id, course_id, uploader_user_id,
              idempotency_key, file_name, byte_size, checksum_sha256, storage_key,
              status, document_version, access_scope)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
            ON CONFLICT (tenant_id, course_id, uploader_user_id, idempotency_key) DO NOTHING
            """;
    String INSERT_JOB = """
            INSERT INTO ingestion_jobs (job_id, document_id, tenant_id, document_version, status)
            VALUES (?1, ?2, ?3, ?4, ?5)
            ON CONFLICT (job_id) DO NOTHING
            """;
    String MARK_QUEUED = """
            UPDATE documents SET status = ?1, updated_at = CURRENT_TIMESTAMP
            WHERE document_id = ?2 AND tenant_id = ?3 AND status = ?4
            """;
    String CLAIM_EXTRACTION = """
            UPDATE documents SET status = ?1, updated_at = CURRENT_TIMESTAMP
            WHERE document_id = ?2 AND tenant_id = ?3 AND document_version = ?4 AND status = ?5
            """;
    String FAIL_EXTRACTION = """
            UPDATE documents SET status = ?1, failure_code = ?2, updated_at = CURRENT_TIMESTAMP
            WHERE document_id = ?3 AND tenant_id = ?4 AND document_version = ?5 AND status = ?6
            """;
    String RELEASE_EXTRACTION = """
            UPDATE documents SET status = ?1, updated_at = CURRENT_TIMESTAMP
            WHERE document_id = ?2 AND tenant_id = ?3 AND document_version = ?4 AND status = ?5
            """;
    String COMPLETE_EXTRACTION = """
            UPDATE documents SET page_count = ?1, updated_at = CURRENT_TIMESTAMP
            WHERE document_id = ?2 AND tenant_id = ?3 AND document_version = ?4 AND status = ?5
            """;
    String UPDATE_JOB_STATUS = """
            UPDATE ingestion_jobs SET status = ?1
            WHERE document_id = ?2 AND tenant_id = ?3 AND document_version = ?4
            """;
    String FAIL_QUEUED = """
            UPDATE documents SET status = ?1, failure_code = ?2, updated_at = CURRENT_TIMESTAMP
            WHERE document_id = ?3 AND tenant_id = ?4 AND document_version = ?5 AND status = ?6
            """;
    String FIND_JOB_STATUS = """
            SELECT status FROM ingestion_jobs
            WHERE job_id = ?1 AND tenant_id = ?2 AND document_id = ?3 AND document_version = ?4
            """;
    String SKIP_JOB = """
            UPDATE ingestion_jobs SET status = ?1
            WHERE job_id = ?2 AND tenant_id = ?3 AND document_id = ?4 AND document_version = ?5
              AND status IN (?6, ?7)
            """;

    /**
     * Tìm tài liệu theo khóa tải lên trong phạm vi đã xác minh.
     *
     * @param tenantId mã tenant sở hữu
     * @param courseId mã khóa học
     * @param uploaderUserId mã người tải lên
     * @param idempotencyKey khóa chống trùng của lượt tải lên
     * @return tài liệu phù hợp nếu tồn tại
     */
    Optional<Documents> findByTenantIdAndCourseIdAndUploaderUserIdAndIdempotencyKey(
            String tenantId, String courseId, String uploaderUserId, String idempotencyKey);

    /**
     * Nạp tài liệu hiện tại thuộc tenant đã xác minh.
     *
     * @param documentId mã tài liệu
     * @param tenantId mã tenant sở hữu
     * @return tài liệu phù hợp nếu tồn tại
     */
    Optional<Documents> findByDocumentIdAndTenantId(String documentId, String tenantId);

    /**
     * Ghi tài liệu nếu chưa có khóa tải lên tương ứng.
     *
     * @param document tài liệu đã kiểm tra dữ liệu
     * @return tài liệu vừa tạo hoặc null nếu khóa đã tồn tại
     */
    @Transactional
    default Documents createIfAbsent(Documents document) {
        int inserted = insertDocumentIfAbsent(document.documentId(), document.tenantId(), document.courseId(),
                document.uploaderUserId(), document.idempotencyKey(), document.fileName(), document.byteSize(),
                document.checksumSha256(), document.storageKey(), document.status(), document.documentVersion(),
                document.accessScope());
        if (inserted == 0) {
            return null;
        }
        return findById(document.documentId()).orElseThrow();
    }

    /**
     * Ghi nhận tác vụ và chuyển tài liệu sang trạng thái chờ xử lý trong một transaction.
     *
     * @param document tài liệu đã gửi vào hàng đợi
     * @return trạng thái hiện tại của tài liệu
     */
    @Transactional
    default Documents markQueued(Documents document) {
        insertIngestionJobIfAbsent(IngestionJobIds.forDocument(document), document.documentId(),
                document.tenantId(), document.documentVersion(), DocumentContract.QUEUED);
        markQueuedIfUploaded(DocumentContract.QUEUED, document.documentId(), document.tenantId(),
                DocumentContract.UPLOADED);
        return findByDocumentIdAndTenantId(document.documentId(), document.tenantId()).orElseThrow();
    }

    /**
     * Thêm bản ghi tài liệu nguyên tử để xử lý các lượt tải lên đồng thời.
     *
     * @param documentId mã tài liệu
     * @param tenantId mã tenant sở hữu
     * @param courseId mã khóa học
     * @param uploaderUserId mã người tải lên
     * @param idempotencyKey khóa chống trùng
     * @param fileName tên tệp
     * @param byteSize dung lượng tệp
     * @param checksumSha256 mã kiểm tra nội dung
     * @param storageKey khóa lưu trữ đối tượng
     * @param status trạng thái ban đầu
     * @param documentVersion phiên bản tài liệu
     * @param accessScope phạm vi truy cập
     * @return số bản ghi được thêm
     */
    @Modifying
    @Query(value = INSERT_DOCUMENT, nativeQuery = true)
    int insertDocumentIfAbsent(String documentId, String tenantId, String courseId, String uploaderUserId,
            String idempotencyKey, String fileName, long byteSize, String checksumSha256, String storageKey,
            String status, int documentVersion, String accessScope);

    /**
     * Thêm tác vụ xử lý dữ liệu nếu tác vụ cùng mã chưa tồn tại.
     *
     * @param jobId mã tác vụ
     * @param documentId mã tài liệu
     * @param tenantId mã tenant sở hữu
     * @param documentVersion phiên bản tài liệu
     * @param status trạng thái tác vụ
     * @return số bản ghi được thêm
     */
    @Modifying
    @Query(value = INSERT_JOB, nativeQuery = true)
    int insertIngestionJobIfAbsent(String jobId, String documentId, String tenantId, int documentVersion,
            String status);

    /**
     * Chuyển trạng thái tài liệu đã tải lên và làm mới thực thể trong JPA.
     *
     * @param queuedStatus trạng thái chờ xử lý
     * @param documentId mã tài liệu
     * @param tenantId mã tenant sở hữu
     * @param uploadedStatus trạng thái đã tải lên
     * @return số bản ghi được cập nhật
     */
    @Modifying(clearAutomatically = true)
    @Query(value = MARK_QUEUED, nativeQuery = true)
    int markQueuedIfUploaded(String queuedStatus, String documentId, String tenantId, String uploadedStatus);

    /**
     * Nhận đúng phiên bản đang chờ; bản tin phát lại không nhận thêm việc.
     *
     * @param processingStatus trạng thái đang xử lý
     * @param documentId mã tài liệu
     * @param tenantId mã tenant
     * @param version phiên bản tài liệu
     * @param queuedStatus trạng thái chờ
     * @return số bản ghi được nhận
     */
    @Modifying
    @Transactional
    @Query(value = CLAIM_EXTRACTION, nativeQuery = true)
    int claimExtraction(String processingStatus, String documentId, String tenantId, int version, String queuedStatus);

    /**
     * Chỉ ghi lỗi nội dung cho phiên bản còn đang xử lý.
     *
     * @param failedStatus trạng thái thất bại
     * @param failureCode mã lỗi không chứa dữ liệu tài liệu
     * @param documentId mã tài liệu
     * @param tenantId mã tenant
     * @param version phiên bản tài liệu
     * @param processingStatus trạng thái đang xử lý
     * @return số bản ghi được cập nhật
     */
    @Modifying
    @Transactional
    @Query(value = FAIL_EXTRACTION, nativeQuery = true)
    int failExtraction(String failedStatus, String failureCode, String documentId, String tenantId,
            int version, String processingStatus);

    /**
     * Trả lỗi hạ tầng về hàng đợi cho cơ chế retry của consumer tương lai.
     *
     * @param queuedStatus trạng thái chờ
     * @param documentId mã tài liệu
     * @param tenantId mã tenant
     * @param version phiên bản tài liệu
     * @param processingStatus trạng thái đang xử lý
     * @return số bản ghi được trả về hàng đợi
     */
    @Modifying
    @Transactional
    @Query(value = RELEASE_EXTRACTION, nativeQuery = true)
    int releaseExtraction(String queuedStatus, String documentId, String tenantId, int version,
            String processingStatus);

    /**
     * Lưu số trang khi tài liệu còn đang xử lý đúng phiên bản.
     * @param pageCount số trang PDF
     * @param documentId mã tài liệu
     * @param tenantId tenant sở hữu
     * @param version phiên bản
     * @param processingStatus trạng thái đang xử lý
     * @return số bản ghi cập nhật
     */
    @Modifying
    @Query(value = COMPLETE_EXTRACTION, nativeQuery = true)
    int completeExtraction(int pageCount, String documentId, String tenantId, int version,
            String processingStatus);

    /**
     * Lưu trạng thái job trong cùng transaction với tài liệu và trang.
     * @param status trạng thái job
     * @param documentId mã tài liệu
     * @param tenantId tenant sở hữu
     * @param version phiên bản
     * @return số bản ghi cập nhật
     */
    @Modifying
    @Query(value = UPDATE_JOB_STATUS, nativeQuery = true)
    int updateJobStatus(String status, String documentId, String tenantId, int version);

    /**
     * Đóng tác vụ hết lượt retry khi document vẫn ở QUEUED.
     * @param failedStatus trạng thái lỗi
     * @param failureCode mã lỗi hạ tầng
     * @param documentId mã tài liệu
     * @param tenantId tenant sở hữu
     * @param version phiên bản
     * @param queuedStatus trạng thái chờ
     * @return số bản ghi cập nhật
     */
    @Modifying
    @Query(value = FAIL_QUEUED, nativeQuery = true)
    int failQueued(String failedStatus, String failureCode, String documentId, String tenantId,
            int version, String queuedStatus);

    /**
     * Đọc trạng thái job theo đủ định danh trước khi xác nhận failure bền vững.
     *
     * @param jobId mã job xác định
     * @param tenantId tenant sở hữu
     * @param documentId mã tài liệu
     * @param version phiên bản tài liệu
     * @return trạng thái job nếu đúng định danh
     */
    @Query(value = FIND_JOB_STATUS, nativeQuery = true)
    Optional<String> findJobStatus(String jobId, String tenantId, String documentId, int version);

    /**
     * Kết thúc đúng job của message stale/deleted mà không sửa document hiện hành.
     *
     * @param skippedStatus trạng thái job sau khi bỏ qua
     * @param jobId mã job
     * @param tenantId tenant sở hữu
     * @param documentId mã tài liệu
     * @param version phiên bản trong message
     * @param queuedStatus trạng thái đang chờ
     * @param processingStatus trạng thái đang xử lý
     * @return số job chuyển trạng thái
     */
    @Modifying
    @Query(value = SKIP_JOB, nativeQuery = true)
    int skipJob(String skippedStatus, String jobId, String tenantId, String documentId, int version,
            String queuedStatus, String processingStatus);
}
