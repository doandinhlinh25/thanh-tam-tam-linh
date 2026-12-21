# Phần F — Chất lượng truy xuất Qwen3 trên synthetic-se v0.2

**Kết luận.** Trên split test, A không dùng instruction có nDCG@8 cao nhất và p95 thấp nhất. Riêng nhóm đã được Thanh Tâm chấm, thêm instruction tăng 0,0068 nDCG@8 và giảm 0,0125 MRR@8. Chỉ có 4 câu có đáp án trong nhóm này. Chưa đủ bằng chứng để đổi cấu hình mặc định. Hai lượt A vượt ngưỡng đề xuất 0,5 nên chưa cần thử model embedding bge-m3. Không bật B trong dịch vụ.

## Toàn bộ split test

Điểm chất lượng là trung bình trên 12 câu có đáp án. Độ trễ tính cả 4 câu không có đáp án. Thời gian B chỉ tính bước xếp hạng lại.

| Chế độ | Recall@20 | MRR@8 | nDCG@8 | p50 ms | p95 ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| A nguyên câu | 1,0000 | 0,8958 | 0,8767 | 522,36 | 713,28 |
| A có instruction | 1,0000 | 0,8500 | 0,8602 | 765,71 | 974,31 |
| B trên ứng viên nguyên câu | 1,0000 | 0,8125 | 0,8387 | 2077,63 | 3763,96 |
| B trên ứng viên có instruction | 1,0000 | 0,8125 | 0,8387 | 2048,17 | 3147,20 |

Mỗi câu chỉ có 10 chunk hợp lệ. Recall@20 luôn bao trùm tập đó nên không phân biệt được thứ hạng. B nhận cùng tập 10 ứng viên ở cả hai chế độ và dùng câu hỏi gốc. Kết quả B giống nhau cho cả 16 câu. A có instruction giảm 0,0165 nDCG@8 và tăng 261 ms p95. Riêng q-019 giảm từ 0,9102 xuống 0,7123 và chi phối gần như toàn bộ chênh lệch trung bình. Đây là câu dùng nhãn nháp.

## Sáu câu vi-* có nhãn người chấm

| Chế độ | Recall@20 | MRR@8 | nDCG@8 | p50 ms | p95 ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| A nguyên câu | 1,0000 | 0,8125 | 0,8356 | 622,12 | 726,25 |
| A có instruction | 1,0000 | 0,8000 | 0,8423 | 878,92 | 978,40 |
| B trên ứng viên nguyên câu | 1,0000 | 0,5625 | 0,7057 | 1706,88 | 2664,33 |
| B trên ứng viên có instruction | 1,0000 | 0,5625 | 0,7057 | 1967,26 | 2380,50 |

| Câu có đáp án | nDCG@8 nguyên câu | Có instruction | B |
| --- | ---: | ---: | ---: |
| vi-009 | 0,5725 | 0,5571 | 0,6010 |
| vi-012 | 0,8746 | 0,9177 | 0,6526 |
| vi-015 | 0,9738 | 1,0000 | 0,6254 |
| vi-018 | 0,9215 | 0,8946 | 0,9439 |

vi-010 và vi-020 chỉ góp vào thống kê thời gian. Nhóm vi-* được chọn theo nguồn nhãn của bản đóng băng, không phải tất cả câu có tiếng Việt. Trong 160 cặp hợp lệ của test, 104 có nhãn, gồm 60/60 cặp vi-* được một người chấm. Chờ Linh chấm độc lập để so đồng thuận. Không dùng điểm model làm nhãn của người thứ hai. Độ chính xác từ chối trả lời chưa được đo.

## Phương pháp và phạm vi

- Dataset và validator từ nhánh claude/project-thread-so68d7 tại b68a910, fingerprint `64de87496d43dafe847e9d5038ca43a222e3ca71cbd41ddaee6cf8a0b323de5a`. Chưa nhập dataset vào main. 13 tài liệu, 45 chunk tổng hợp tiếng Anh, 29 câu, 16 câu test. Dùng canonical authorization case để lọc trước khi tính cosine. Chỉ dùng qrels khi chấm điểm.
- Qwen/Qwen3-Embedding-0.6B tại `97b0c614be4d77ee51c0cef4e5f07c00f9eb65b3` qua vLLM CPU loopback, 1024 chiều, qwen3e-0.6b-1024-v1. Nhúng mỗi chunk nguyên văn một lần. Tiền tố chỉ áp dụng cho câu hỏi là `Instruct: Given a question, retrieve passages that answer the question\nQuery: ` với xuống dòng thực và một dấu cách cuối.
- A làm nóng hai chế độ, chạy tuần tự hai vòng, đảo thứ tự từng cặp. Kiểm tra thứ hạng không thay đổi giữa các vòng. 32 quan sát mỗi chế độ, percentile theo nearest rank. Thời gian gồm HTTP nhúng câu hỏi và cosine trong bộ nhớ, không gồm nạp dữ liệu, lập chỉ mục, MongoDB, Tenant, Chat hay mạng production.
- B sử dụng CrossEncoderReranker của repo, BAAI/bge-reranker-v2-m3 tại `953dc6f6f85a1b2dbfca4c34a2796e7dde08d41e` từ cache offline, CPU 4 luồng, batch 10, max length 512. 16 quan sát mỗi chế độ sau làm nóng. Reranker nhận đúng thứ tự đầu vào đã lưu ở A, kiểm tra lại quyền và tính toàn vẹn của tập ứng viên. Thời gian B không gồm A. Không cộng hai p95 để suy ra p95 toàn tuyến.
- Tái sử dụng evaluation.metrics và cách chọn câu có đáp án của runner. Grade từ 2 trở lên là liên quan cho Recall và MRR. nDCG dùng gain 2^grade − 1, chunk chưa chấm có gain 0. Kiểm tra độc lập lại tập ứng viên, MRR và nDCG trên dữ liệu kết quả. Không dùng điểm chuẩn tổng hợp này để nghiệm thu production.

## Chạy lại

Dùng Python có phụ thuộc evaluation của Retrieval, torch 2.10.0, transformers 5.3.0 và sentence-transformers 5.2.3. Dùng worktree riêng tại b68a910 cho dataset và validator. Ví dụ bên dưới trỏ đến worktree đã có trên máy chạy. Chạy từ gốc nhánh v6 sau khi chuẩn bị cache theo [runbook Qwen3](linh-v6-qwen3.md). Dùng tên file đầu ra mới để không ghi đè lần trước.

```powershell
$env:PYTHONPATH='D:/Software Engineer/tt-l08-v02/services/retrieval-service'
$env:HF_HUB_OFFLINE='1'
$env:TRANSFORMERS_OFFLINE='1'
$env:PYTHONDONTWRITEBYTECODE='1'
$env:PYTHONUTF8='1'
$data=Join-Path $env:PYTHONPATH 'evaluation/datasets/synthetic-se-v0.2'
python -m evaluation.dataset.validator --dataset $data
docker compose -f infrastructure/sandbox/embedding.compose.yaml up -d --pull never embedding-model
# Chờ /health trên 127.0.0.1:8090 trả 200.
python infrastructure/sandbox/qwen_eval.py $data "$env:TEMP/qwen-a.json"
docker compose -f infrastructure/sandbox/embedding.compose.yaml stop embedding-model
$env:OMP_NUM_THREADS='4'
$env:MKL_NUM_THREADS='4'
python infrastructure/sandbox/qwen_rerank.py $data "$env:TEMP/qwen-a.json" "$env:TEMP/qwen-b.json"
python -m unittest discover -s infrastructure/sandbox -p "test_qwen*.py"
```

## Bàn giao

Các commit sau nằm trên nhánh codex/linh-v6-qwen3 theo thứ tự cha → con.

- 52dbe1e → eb87f82 → 867012c. qwen_smoke.py, qwen_eval.py, test_qwen_eval.py và pin CI. A chạy thành công, 5 test qua.
- 867012c → be2a601 → 52fd7e1. qwen_rerank.py, test_qwen_rerank.py và pin CI. B chạy thành công, tổng 7 test qua. Auth scope PASS, Node 6 PASS và 10 SKIP trên Windows. Review độc lập duyệt push riêng. Chưa nghiệm thu chính thức.

Đã kiểm tra [PR #78 của Duy Tâm](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/78) tại a3116ac. PR đang mở, mergeable và cả 6 kiểm tra CI qua tại thời điểm kiểm tra. Kong đã có route DELETE tài liệu course và GET tiến độ trên nhánh này. Handoff chốt quyền, hoàn khoản ledger course duy nhất sau khi xác nhận xóa S3 và chỉ phát document.deleted sau cleanup. Document vẫn cần hai handler, khóa công việc đang chạy, cleanup bền vững và hoàn quota một lần. Notification cần hỗ trợ loại sự kiện mới. Chưa merge hoặc sửa nhánh của Duy Tâm.
