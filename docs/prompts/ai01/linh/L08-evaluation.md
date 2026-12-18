# L08 · Đánh giá dense retrieval A

Đọc [quy tắc chung](README.md) trước khi làm. Kiểm tra bằng chứng từ L06.

## Đầu vào

Kiểm kê services/retrieval-service/evaluation/datasets/synthetic-se-v0.1, qrels, authorization_cases và metrics hiện có. Cùng Thanh Tâm chốt hướng dẫn gán nhãn và quyền dùng dữ liệu.

## Công việc

Bổ sung câu hỏi tiếng Việt có và không có đáp án, hard negatives, nguồn và trang. Tách train/dev/test theo tài liệu hoặc khóa học. Nếu chưa được duyệt dữ liệu thật, chỉ chuẩn bị schema và runner trên fixture được phép.

## Điều kiện bàn giao

Kiểm công thức với fixture biết trước đáp án và xác nhận split không giao nhau. Ghi Recall@K, MRR@K, nDCG@K, độ trễ, số lần lộ dữ liệu, seed, phiên bản corpus, model, index và lệnh chạy lại. Báo riêng kết quả synthetic.
