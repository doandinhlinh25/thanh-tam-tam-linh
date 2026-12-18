# Faithfulness Variant A — chấm lại bằng nhãn đề xuất ngày 2026-12-16

**Trạng thái:** nhãn do AI đề xuất (một lượt chấm). Tam (Người 4) đã xác nhận bốn ca biên q-007, q-008, q-017, q-019 ngày 2026-12-16 (xem bên dưới). Nhãn vẫn chưa được người chấm độc lập hiệu chuẩn, nên không dùng số liệu này như kết quả benchmark đã nghiệm thu. Ngày 2026-12-18 một người chấm độc lập đã chấm lại và khớp 55/56 claim (kappa 0,79), xem [so sánh](../../2026-12-18/faithfulness-independent-review/README.md).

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
- **q-017 (3/4):** người chấm coi một nhận định về chi phí là không được hỗ trợ. Câu trả lời khẳng định chắc chắn hơn nguồn (bỏ "can"). Tam đã xác nhận giữ cách chấm này.

## Xác nhận của Người 4 (2026-12-16)

Tam đã xem nguyên văn câu hỏi, câu trả lời, các chunk được trích dẫn và nhãn của Người 2 cho bốn ca cần xác nhận, rồi giữ nguyên toàn bộ nhãn. Tổng điểm vẫn là 54/56.

| Ca | Nhãn | Quyết định |
| --- | ---: | --- |
| q-007 | 5/6 | Giữ. Dịch "functional requirement" thành "yêu cầu phi chức năng" làm ngược nghĩa nguồn, nên claim đó không được hỗ trợ. |
| q-008 | 4/4 | Giữ. Cách ghép [5] → c-a2-process-01 và [7] → c-a2-process-02 là đúng. |
| q-017 | 3/4 | Giữ. Nguồn nói "can increase", câu trả lời khẳng định "làm tăng", tức mạnh hơn nguồn. Quy tắc này đã được thêm vào [rubric](../../../../services/chat-service/app/evaluation/docs/rubric.md) (bỏ từ rào đón thì không supported). |
| q-019 | 6/6 | Giữ. Cách ghép [2] → c-b2-ai-01 và [5] → c-b2-ai-03 là đúng. |

Ở q-007, q-008, q-019, cách ghép citation không còn là giả định. `CitationValidator.build_citations` tạo danh sách citation theo thứ tự [n] xuất hiện lần đầu trong câu trả lời, nên thứ tự trong observations chính là thứ tự đó. Nội dung từng chunk cũng khớp với vế câu đứng cạnh nó.

Chi tiết từng claim xem trong [claim_review.json](../faithfulness-review/claim_review.json) và [error_analysis.md](../faithfulness-review/error_analysis.md).

## Giới hạn

1. Nhãn do AI đề xuất, chỉ một lượt, không chấm mù và không có số liệu đồng thuận giữa người chấm. Cần ít nhất một người chấm độc lập hiệu chuẩn trên vài câu, rồi chạy lại `score` với `--label-source human`.
2. Observations của lượt 2026-12-14 chưa ghi chỉ số citation, nên cách ghép ở q-007, q-008, q-019 được suy từ code và được Tam xác nhận như trên. Từ commit `92585cc`, runner ghi `citation_index` cho mỗi citation, nên lượt chạy sau không cần suy luận nữa.
3. Dữ liệu là bộ tổng hợp, cohort nhỏ (test có 6 câu trả lời). Đây không phải đo chất lượng trên tài liệu thật, vì Document chưa có vector search.
4. Chỉ có Variant A. Variant B/C vẫn chờ reranker.
