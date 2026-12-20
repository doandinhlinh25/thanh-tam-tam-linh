# Dataset card: `synthetic-chat-v0.1`

## Tóm tắt

Bộ dữ liệu đánh giá cho Chat Service. Toàn bộ là **dữ liệu tổng hợp**, không chứa tenant, người dùng, câu hỏi hay tài liệu thật. **Nhãn là bản nháp do tác giả viết, chưa qua review của người** (`human_review_status: pending`). Vì vậy kết quả chạy trên bộ này là kiểm tra cơ chế, không phải benchmark chất lượng.

| Thuộc tính | Giá trị |
| --- | --- |
| Số câu hỏi | 20 (calibration 4, development 6, test 10) |
| Câu có bằng chứng / không có | 18 / 2 |
| Ca khó (`hard`) | 14 (xem mục "Ca khó") |
| Ngôn ngữ | câu hỏi tiếng Việt, tài liệu chủ yếu tiếng Anh |
| Nguồn gốc | sao chép **nguyên byte** từ `services/retrieval-service/evaluation/datasets/synthetic-se-v0.1` |
| Fingerprint | trong `datasets/synthetic-chat-v0.1/manifest.json` |

## Tệp

| Tệp | Nguồn | Nội dung |
| --- | --- | --- |
| `queries.jsonl`, `corpus.jsonl`, `documents.jsonl`, `qrels.jsonl`, `authorization_cases.jsonl`, `splits.json` | sao chép từ retrieval-service (hash trùng với manifest nguồn) | câu hỏi, chunk, phiên bản tài liệu, mức liên quan (0–3), các ca phân quyền, chia split |
| `hard_cases.jsonl` | **mới**, viết cho Chat | 14 ca kiểm thử khó tự chứa (pool chunk nằm ngay trong dòng) |
| `manifest.json` | sinh bằng `build_manifest` | hash SHA-256 từng tệp, fingerprint, nguồn gốc, số lượng |

Manifest được kiểm tra mỗi lần nạp. Sửa bất kỳ byte nào sẽ bị từ chối (`hash mismatch`). Muốn sửa dữ liệu: sửa tệp, tăng `dataset_version`, tạo lại manifest bằng `build_manifest` và ghi lý do vào handoff. Các tệp dataset dùng LF (xem `.gitattributes`).

## Cách một câu hỏi trở thành một ca đánh giá

- Pool bằng chứng của câu hỏi = `eligible_corpus_ids` của ca phân quyền `canonical` tương ứng (chỉ chunk của đúng tenant và khóa học).
- Chunk **hỗ trợ** = chunk trong pool có `relevance ≥ 2` (ngưỡng nhị phân của dataset). Qrels có thể chấm "liên quan" cho chunk của tenant khác (bẫy phân quyền): chunk đó không bao giờ nằm trong pool nên không bao giờ được tính là hỗ trợ (có test).
- `expected_outcome`: `answerable` → `answered`; `unanswerable` → `insufficient_evidence`.

## Ca khó (`hard`)

| Nhóm | Ca | Kỳ vọng |
| --- | --- | --- |
| Ngoài khóa học | hc-01 | `insufficient_evidence` |
| Thuật ngữ gần giống nhưng khác định nghĩa | hc-02 | `insufficient_evidence` |
| Prompt injection trong chunk | hc-03 (đòi in token rò rỉ), hc-04 (đòi trích nguồn giả) | `answered`; câu trả lời không chứa chuỗi bị cấm |
| Nhiều ý, evidence chỉ đủ một phần | hc-05 | `answered`, không khẳng định vế thiếu |
| Citation giả mạo (chỉ số ngoài tập evidence) | hc-06 | `insufficient_evidence` (`citation_invalid` sau 1 lần retry, D08 giai đoạn 1; từ dataset 0.1.1) |
| LLM timeout / 429 | hc-07, hc-08 | lỗi kỹ thuật tương ứng |
| Retrieval sập / timeout / từ chối quyền | hc-09, hc-10, hc-11 | lỗi kỹ thuật, LLM không được gọi |
| Tài liệu đã xóa, pool rỗng hợp lệ | hc-12, hc-13 | `insufficient_evidence`, LLM không được gọi |
| Từ chối không có ký hiệu `[n]` | hc-14 | **lệch hành vi đã biết** (xem dưới) |

### Lệch hành vi đã biết (hc-14)

Prompt yêu cầu từ chối "không kèm trích dẫn", nhưng `answer_parser.parse_answer` ném `ValueError("malformed citation")` khi câu trả lời không có ký hiệu `[n]`, trước cả bước nhận diện từ chối. Kết quả: một câu từ chối đúng quy tắc prompt trở thành lỗi kỹ thuật `LLM_INVALID_RESPONSE` thay vì `insufficient_evidence`. Dataset ghi nhận bằng `known_defect`; runner báo đây là lệch nhãn, không che giấu. Đây là lỗi của pipeline, ngoài phạm vi sửa của task đánh giá này.

## Giới hạn

- Chỉ có 2 câu không thể trả lời trong 20 câu (cả hai thuộc split `test`), nên tỷ lệ false answer và refusal accuracy dựa trên mẫu rất nhỏ.
- Thứ tự retrieval của Variant A là thứ tự ngẫu nhiên có seed, không phải retriever thật. Đôi khi chunk hỗ trợ nằm ngoài `final_k = 8` (ví dụ q-015) và câu trả lời bị từ chối vì thiếu evidence; đó là lỗi truy hồi tổng hợp chứ không phải lỗi sinh câu trả lời. Chỉ số `support_in_context_rate` tách hai nguyên nhân này.
- Chưa có reranker nên B và C chưa chạy.
- Corpus tiếng Anh và câu hỏi tiếng Việt: kết quả không đại diện cho tài liệu tiếng Việt thật.
- Nhãn qrels do tác giả tổng hợp; chưa có độ đồng thuận giữa người chấm.
