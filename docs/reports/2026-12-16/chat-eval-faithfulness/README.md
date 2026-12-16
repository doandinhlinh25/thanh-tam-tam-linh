# Faithfulness Variant A — chấm lại bằng nhãn đề xuất ngày 2026-12-16

**Trạng thái:** nhãn do AI đề xuất (một lượt chấm), chưa được người độc lập hiệu chuẩn. Không dùng số liệu này như kết quả benchmark đã nghiệm thu.

## Nguồn

- Lượt chạy: gói `faithfulness-review-pack-2026-12-14.zip` (SHA-256 `94d50522…`), Variant A, model `gemini-2.5-flash`, 34 ca, 17 ca `answered`. File `observations.jsonl` trong gói có SHA-256 `12e9db89…`, khớp với [review_manifest.json](../faithfulness-review/review_manifest.json).
- Nhãn: [faithfulness_labels_completed.csv](../faithfulness-review/faithfulness_labels_completed.csv) do Người 2 thực hiện theo yêu cầu của Người 4 (commit `1317d84`). Bản chấm dùng Codex, một lượt, không chấm mù.
- Cách tính: `python -m app.evaluation.cli score --label-source ai-proposed`, dùng đúng code metric của chat-service. Kết quả nằm trong [variant-a-score](variant-a-score/). Thư mục này chỉ có số liệu tổng hợp, không chép câu hỏi hay câu trả lời.

## Kết quả theo cohort

| Cohort | Faithfulness (đề xuất) | Ca answered có nhãn | Citation precision | Refusal accuracy |
| --- | ---: | ---: | ---: | ---: |
| test | 25/25 = 100% | 6/6 | 6/7 = 85,7% | 8/10 = 80% |
| development | 19/21 = 90,5% | 6/6 | 8/8 = 100% | 6/6 = 100% |
| calibration | 7/7 = 100% | 3/3 | 3/3 = 100% | 3/4 = 75% |
| hard | 3/3 = 100% | 2/2 | 2/2 = 100% | 6/7 = 85,7% |
| Gộp (chỉ mô tả) | 54/56 = 96,43% | 17/17 | 19/20 = 95% | 23/27 = 85,2% |

Hai claim không được hỗ trợ đều nằm ở cohort development:

- **q-007 (5/6):** câu trả lời gọi yêu cầu chức năng là "yêu cầu phi chức năng". Đây là lỗi dịch thuật ngữ của model, mâu thuẫn với chunk được trích dẫn.
- **q-017 (3/4):** người chấm coi một nhận định về chi phí là không được hỗ trợ. Họ tự ghi đây là quyết định thận trọng, cần hiệu chuẩn.

Chi tiết từng claim xem trong [claim_review.json](../faithfulness-review/claim_review.json) và [error_analysis.md](../faithfulness-review/error_analysis.md).

## Giới hạn

1. Nhãn do AI đề xuất, chỉ một lượt, không chấm mù và không có số liệu đồng thuận giữa người chấm. Cần ít nhất một người chấm độc lập hiệu chuẩn trên vài câu, rồi chạy lại `score` với `--label-source human`.
2. Ở q-007, q-008 và q-019, việc ghép `[n]` với chunk chỉ là giả định, vì observations của lượt 2026-12-14 chưa ghi chỉ số citation. Từ commit `92585cc`, runner ghi `citation_index` cho mỗi citation, nên lượt chạy sau không còn phải đoán.
3. Dữ liệu là bộ tổng hợp, cohort nhỏ (test có 6 câu trả lời). Đây không phải đo chất lượng trên tài liệu thật, vì Document chưa có vector search.
4. Chỉ có Variant A. Variant B/C vẫn chờ reranker.
