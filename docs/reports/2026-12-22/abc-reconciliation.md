# A/B/C trên synthetic-se v0.2: chạy lại C và đối chiếu hai bộ số

Ngày 2026-12-22 có hai bộ số A/B cho split test của synthetic-se v0.2, trông như mâu thuẫn nhau:

| Nguồn | nDCG@8 A | nDCG@8 B | nDCG@8 C |
| --- | ---: | ---: | ---: |
| [Báo cáo A/B của Người 4](reranker-ab-synthetic-se-v0.2-test/report.md) | 0,388 | 0,851 | chưa chạy |
| [Kết quả của Linh](linh-abc.json) (`plain`) | 0,877 | 0,839 | 0,853 |

Lượt này chạy lại toàn bộ A/B/C theo [runbook C](../../runbooks/linh-c.md) và so từng câu một. Kết quả là hai bộ số không mâu thuẫn, vì chúng đo hai thứ khác nhau.

## Vì sao khác

1. **A không phải cùng một thứ.** Trong `evaluation.reranking`, A là thứ tự tổng hợp `seeded_eligible`. Thứ tự này không dựa trên độ tương đồng vector, README của module cũng ghi rõ điều đó. A của Linh là Qwen3-Embedding-0.6B dense search thật trên index `qwen3e-0.6b-1024-v1`. Vì vậy 0,388 chỉ là mốc ngẫu nhiên có seed, không phải chất lượng dense search.
2. **B giống hệt nhau, chỉ khác cách lấy trung bình.** Cả 16 câu đều có cùng tập ứng viên và cùng thứ tự top 8 của B, nên nDCG từng câu trùng khít. Báo cáo A/B lấy trung bình trên mọi câu có nDCG xác định, tức 13 câu, gồm cả `vi-010`. Câu này không trả lời được nhưng có nDCG 1,0. Linh chỉ lấy trung bình trên 12 câu trả lời được. Thêm `vi-010` vào thì (0,8387 × 12 + 1,0) / 13 = 0,851.

Báo cáo cuối nên dùng bộ số của Linh: A là dense thật và chỉ tính câu trả lời được. Không nên ghi "B hơn A" dựa trên báo cáo A/B tổng hợp.

## Chạy lại C

- Môi trường riêng theo runbook: `uv sync --locked --extra dev`, thêm `torch==2.11.0` và `transformers==4.57.6`, Python 3.13, CPU.
- Base `BAAI/bge-reranker-v2-m3` revision `953dc6f6…`, chạy offline từ cache.
- `python -m evaluation.reranking.train_c` cho checkpoint có SHA-256 `6b38d222c67b039538a94d2f1be0adb25f473778f3aa36a80495e430568f4c55`. Mã này trùng khít `projection_sha256` của Linh. Objective giảm từ 0,4727 xuống 0,2037.
- Qwen chạy bằng fixture CPU (`linh-ready-qwen-cpu`, `127.0.0.1:8090`) theo [runbook index](../../runbooks/linh-index.md). Sau đó chạy `qwen_eval.py` và `qwen_abc.py`.

## Kết quả (split test, `plain`, final_k 8)

| | nDCG@8 | MRR@8 | nDCG@8, 6 câu nhãn người | MRR@8, 6 câu nhãn người |
| --- | ---: | ---: | ---: | ---: |
| A: Qwen dense | 0,877 | 0,896 | 0,836 | 0,813 |
| B: BGE gốc | 0,839 | 0,813 | 0,706 | 0,563 |
| C: BGE + projection đã tinh chỉnh | 0,853 | 0,847 | 0,764 | 0,667 |

Recall@20 bằng 1,0 cho cả ba, vì B và C chỉ sắp xếp lại đúng tập ứng viên của A.

- Mọi chỉ số chất lượng ở chế độ `plain` trùng khít `linh-abc.json`. Ở chế độ `instruction`, nDCG của A lệch nhẹ (0,8589 so với 0,8606 của Linh, nhóm nhãn người 0,8385 so với 0,8423). Đây là sai số embedding của Qwen trên CPU, B và C không bị ảnh hưởng.
- C tốt hơn B trên cả hai nhóm câu nhưng vẫn kém A. Trên bộ dữ liệu tổng hợp này, rerank chưa thêm giá trị so với dense search.
- Độ trễ đo trên máy này: A p50 0,8 s, p95 1,1 s. B và C chạy chung một lượt tính đặc trưng, p50 3,8 s, p95 10,3 s trên CPU. Lượt đo của Linh là 4,8 s và 6,1 s. Độ trễ phụ thuộc tải máy, không dùng để kết luận. Mặc định `RETRIEVAL_RERANKER_TIMEOUT_SECONDS` là 4 s, nên trên CPU B và C sẽ thường rơi về thứ tự A.

## Giới hạn

- Có 16 câu, trong đó 12 câu trả lời được và chỉ 6 câu có nhãn người. Corpus là văn bản tổng hợp. Chênh lệch giữa A, B và C chưa đủ để coi là có ý nghĩa thống kê.
- C được train trên 16 bộ tự soạn và không đọc qrels. Kết quả này chưa nói gì về dữ liệu thật.
- Chat luôn gửi `pipeline_variant=A`, nên kết quả này chưa ảnh hưởng tới câu trả lời của Chat. Đánh giá phía Chat cho B và C cần thêm một adapter `RerankerPort`.
- Checkpoint C, file `dense.json` và `abc.json` của lượt này không được commit.
