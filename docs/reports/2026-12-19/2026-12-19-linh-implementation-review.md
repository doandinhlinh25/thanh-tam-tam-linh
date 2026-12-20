# Review cục bộ ngày 19/12/2026

**REQUEST CHANGES** cho nghiệm thu toàn bộ backlog. Đây là tự kiểm tra trên diff từ `cbfc1fff`. Chưa có review độc lập, chưa đủ điều kiện tích hợp hoặc tự nghiệm thu D03.

## Phát hiện

| Mức | Phân loại và vị trí | Bằng chứng và ảnh hưởng | Hướng xử lý |
| --- | --- | --- | --- |
| High | Khoảng trống đã xác nhận, D05 | Không tìm thấy nhánh discovery trong Git hiện tại hoặc refs trên origin. GitHub trả 422 với cả ba SHA rút gọn. Thiếu worker và migration nên không thể chứng minh READY | Linh cung cấp source D05 và hồ sơ model, dimension, metric, normalization, index version được duyệt. Port có đối chiếu quota và cấu hình Auth/Tenant |
| High | Khoảng trống đã xác nhận, Document API | document.v1.yaml ghi chờ thống nhất. document-operations.v1.yaml không có course delete. Đề xuất vector-search khác đường dẫn và DTO trong Document v1 | Chủ Document và Tenant chốt quyền, đường dẫn, schema và điều kiện lọc ACL trước top-K. Giữ probe mặc định đóng |
| High | Cổng tích hợp, .github/scripts/check-auth-scope.sh | Lệnh kiểm tra diff origin/main trả 1 tại CommittedChunkReader.java. Danh sách đã duyệt chưa bao phủ ứng viên | Chuyển CI01 xem xét phạm vi cụ thể. Không chỉnh gate hay tự cấp quyền |
| Medium | Rủi ro, CommittedChunkReader | Snapshot chỉ chứng minh trạng thái lúc đọc. Tài liệu có thể bị xóa sau khi đóng transaction | D05 phải xác minh lại tenant, course, version, operation, trạng thái và toàn bộ vector khi kích hoạt |
| Medium | Giới hạn bằng chứng, Retrieval | HTTP loopback chạy đúng adapter nhưng upstream giả lập. Điểm synthetic không đo độ trễ hay khả năng tìm kiếm thật | Chạy với index thật, kiểm chứng pre/post, stale index và Chat citation khi chốt hợp đồng |

## Đối chiếu mã và test

- Reader chạy khi bật chunking. Một snapshot kiểm tra khóa job, reservation, owner, fencing token, audit, tài liệu course và từng trang. D04 xử lý sau khi đóng transaction. Không có nhánh ghi READY.
- Claim và terminal event của worker cũ ràng buộc attempt, tenant, course và phiên bản. Không khớp tài liệu hoặc job sẽ hủy transaction. Test chủ động chuyển trạng thái giữa kiểm tra manifest và ghi.
- Hai HTTP client có vòng đời do ứng dụng quản lý. Probe chạy trước Document trong ngân sách sẵn có. Kiểm tra quyền cuối cùng vẫn nằm trước khi trả dữ liệu. Không thêm endpoint hay truy cập chéo DB.
- Các truy vấn nháp nằm ngoài dataset khóa phiên bản. Dữ liệu kiểm thử và qrels hiện có giữ nguyên. Xem [kết quả AC1–AC7](2026-12-19-linh-implementation-test.md).
- Phạm vi diff gồm Document, Retrieval và tài liệu công việc. Không sửa code khi review, không thay đổi gateway, Auth, Tenant, Chat, CI hoặc các biến môi trường thật.
