# L04 · Xóa tài liệu và thu hồi quyền

Đọc [quy tắc chung](README.md) trước khi làm. Kiểm tra bằng chứng từ L03.

## Đầu vào

So sánh contract course với personal. Tái sử dụng luồng xóa personal đã có. Xác nhận API và quyền xóa course với chủ contract trước khi bổ sung.

## Công việc

Chặn truy xuất ngay khi bắt đầu xóa hoặc quyền bị thu hồi. Kiểm tra version trước mỗi lần ghi và công bố kết quả. Dọn object, chunk, vector theo cơ chế retry an toàn. Đối chiếu cách hoàn quota với Tenant.

## Điều kiện bàn giao

Chứng minh bằng test xóa hai lần, xóa giữa lúc embedding, worker cũ chạy lại, lỗi storage và truy cập chéo tenant. Không trả evidence cũ, không khôi phục READY, không hoàn quota hai lần.
