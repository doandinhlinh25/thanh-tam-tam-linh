# H12 · Chốt biến thể C và đánh giá

Đọc [quy tắc chung](README.md) trước khi làm. Chỉ thực hiện sau khi phạm vi ngoài MVP được duyệt. Kiểm tra bằng chứng từ H11.

## Đầu vào

Đối chiếu phân công 03 gọi C là fine-tune với README Retrieval trên main gọi C là hybrid. Xin quyết định của chủ mô hình trước khi chọn pipeline.

## Công việc

Nếu chọn fine-tune, tái sử dụng split L08. Cố định seed, base checkpoint, tokenizer, hyperparameter và cấu hình. Ghi checksum và tham chiếu checkpoint, không đưa model lớn hoặc dữ liệu riêng vào Git. Nếu chọn hybrid, ghi phạm vi thay thế cần duyệt trước khi huấn luyện.

## Điều kiện bàn giao

Bàn giao lệnh tái lập và so A/B/C trên cùng test set với metrics L08, chi phí và ca lỗi. Chỉ kết luận cải thiện khi số liệu chứng minh.
