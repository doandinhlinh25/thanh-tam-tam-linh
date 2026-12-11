package com.linh.document.repository;

import com.linh.document.services.extraction.ExtractedPage;
import java.util.List;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

/** Ghi văn bản từng trang trong transaction do Document Service sở hữu. */
@Repository
public class ExtractedPagesRepository {
    private static final String DELETE_PAGES = """
            DELETE FROM extracted_pages WHERE tenant_id = ? AND document_id = ? AND document_version = ?
            """;
    private static final String INSERT_PAGE = """
            INSERT INTO extracted_pages (tenant_id, document_id, document_version, page_number, text_content)
            VALUES (?, ?, ?, ?, ?)
            """;
    private static final String COUNT_PAGES = """
            SELECT count(*) FROM extracted_pages
            WHERE tenant_id = ? AND document_id = ? AND document_version = ?
            """;
    private final JdbcTemplate jdbc;

    /** @param jdbc kết nối cùng database và transaction của Document */
    public ExtractedPagesRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /**
     * Thay trọn bộ trang của một phiên bản trong transaction gọi vào.
     *
     * @param tenantId tenant sở hữu
     * @param documentId mã tài liệu
     * @param version phiên bản tài liệu
     * @param pages các trang theo thứ tự gốc, kể cả trang trống
     */
    public void replace(String tenantId, String documentId, int version, List<ExtractedPage> pages) {
        jdbc.update(DELETE_PAGES, tenantId, documentId, version);
        pages.forEach(page -> jdbc.update(INSERT_PAGE, tenantId, documentId, version,
                page.pageNumber(), page.text()));
    }

    /**
     * Đếm trang đã commit để chỉ xác nhận một message giao lại khi kết quả còn đầy đủ.
     *
     * @param tenantId tenant sở hữu
     * @param documentId mã tài liệu
     * @param version phiên bản tài liệu
     * @return số trang đã lưu
     */
    public long count(String tenantId, String documentId, int version) {
        return jdbc.queryForObject(COUNT_PAGES, Long.class, tenantId, documentId, version);
    }
}
