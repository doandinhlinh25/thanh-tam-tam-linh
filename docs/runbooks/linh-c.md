# L09 · Huấn luyện và vận hành C

## Tái lập trên CPU

Dùng Python 3.13, PyTorch CPU 2.11.0 và Transformers 4.57.6. Lần đo dùng
các gói ML cục bộ, cộng với môi trường dev theo uv.lock cho Retrieval.
Từ services/retrieval-service tạo môi trường riêng, chạy `uv sync --locked --extra dev`,
sau đó `uv pip install torch==2.11.0 transformers==4.57.6`. Không sync lại
trong lúc chạy vì uv có thể bỏ các gói bổ sung. Tải snapshot
`BAAI/bge-reranker-v2-m3` revision `953dc6f6f85a1b2dbfca4c34a2796e7dde08d41e`
với config, tokenizer và model.safetensors vào thư mục chỉ đọc. Không dùng mã remote.
Đặt BASE là đường dẫn snapshot, HEAD_C là đường dẫn file mới ngoài Git.
Trong shell đã kích hoạt môi trường, từ services/retrieval-service chạy

```sh
python -m evaluation.reranking.train_c "$BASE" "$HEAD_C"
python -m pytest tests/evaluation/test_train_c.py tests/integration/test_inference.py
```

Dữ liệu train_c.json gồm 16 bộ tự soạn, mỗi bộ một câu, một đoạn đúng và một đoạn
gây nhiễu. Không đọc qrels khi train. Giữ cố định encoder và dense layer, tối ưu
1.024 trọng số out_proj bằng pairwise logistic loss và L2 về B. Bias giữ nguyên.
Seed 42, 60 bước Adam, LR 0.003, L2 0.01, batch trích đặc trưng 4, max length 512.
Dùng SHA-256 in sau huấn luyện cho checkpoint vừa tạo. Khi dùng checkpoint đã đo,
đối chiếu mã đầy đủ trong [kết quả](../reports/2026-12-22/linh-abc.json).
Không commit model hoặc token. Định danh phiên bản trả về chứa 16 ký tự đầu digest.
Không thay trọng số hoặc chỉnh siêu tham số theo test. Tập train nhỏ nên cần đánh
giá thêm trên dữ liệu mới trước khi triển khai rộng.

## Cấu hình và rollback

Đặt RETRIEVAL_C_ENABLED=true, RETRIEVAL_C_BASE, RETRIEVAL_C_CHECKPOINT,
RETRIEVAL_C_SHA256 và RETRIEVAL_C_THREADS=4. Đặt RETRIEVAL_C_TOKEN riêng
ít nhất 32 ký tự qua secret store khi chạy [HTTP inference](../../services/retrieval-service/README.md).
Chỉ mở loopback. Không cho client bên ngoài gửi nội dung trực tiếp.
Retrieval tự gọi cùng scorer trong tiến trình sau khi kiểm ACL. Một tiến trình
inference độc lập sẽ nạp thêm một bản model. Tham số RETRIEVAL_RERANKER_TIMEOUT_SECONDS
mặc định 4 giây có thể không đủ trên CPU. Nếu quá hạn, search giữ thứ tự A và báo
degraded, endpoint inference trả 504. Theo dõi tỷ lệ degraded và latency riêng.
Rollback bằng cách yêu cầu A, tắt RETRIEVAL_C_ENABLED, dừng worker riêng và khởi động
lại Retrieval. Giữ checkpoint để đối chiếu.

## Đánh giá

Chạy [Qwen và Document](linh-index.md) trước. Từ gốc repo, đặt PYTHONPATH
trỏ tới services/retrieval-service và biến DATA trỏ đến evaluation/datasets/synthetic-se-v0.2
bên trong service. DENSE và ABC là hai file kết quả mới ngoài repo.

```sh
python infrastructure/sandbox/qwen_smoke.py --benchmark
python infrastructure/sandbox/qwen_eval.py "$DATA" "$DENSE"
python infrastructure/sandbox/qwen_abc.py "$DATA" "$DENSE" "$BASE" "$HEAD_C" "$ABC" --sha256 "$RETRIEVAL_C_SHA256"
```

Thử nghiệm trên CPU local dùng Transformers, tokenizer cùng revision, padding trái,
lấy token cuối, chuẩn hóa L2, giới hạn 1024 token. Đo bằng HTTP tương thích OpenAI
trên loopback, chưa xác nhận vLLM. Chạy với một tiến trình và 4 luồng. Máy này dùng
được cho demo A quy mô nhỏ. Với 5.000 vector, p95 Mongo lần trước vượt 5 giây
ở 1024 chiều. Dùng profile 512 riêng theo runbook index và đo lại trước khi demo
ở tải đó. Không trộn hai index. Script đánh giá trên chỉ nhận profile 1024.

Báo cáo B và C dùng chung một lần tính đặc trưng trên mỗi tập ứng viên giống nhau.
Thời gian này chỉ đo rerank và cả hai phép chiếu. Không cộng các phân vị để suy
ra độ trễ đầu cuối. A đo embedding câu hỏi và xếp hạng trong bộ nhớ. Không dùng
kết quả này để nghiệm thu Kong, Mongo, Chat hoặc kiểm soát quyền thực tế.
