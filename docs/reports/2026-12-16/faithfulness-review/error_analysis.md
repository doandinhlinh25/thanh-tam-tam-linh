# Human analysis — bản chấm hỗ trợ bằng AI

## Trạng thái nhãn

**faithfulness: chưa có nhãn độc lập**. Đây là một lượt chấm bởi Codex, chưa có
hai người chấm độc lập, chưa hiệu chuẩn 5 câu và không có số liệu đồng thuận.
Không dùng kết quả này để tuyên bố đã hoàn tất đánh giá thủ công độc lập.
Người chấm đã tiếp cận observations có metadata expected_outcome/supporting;
đây không phải lượt chấm mù. Các metadata đó không được dùng thay cho việc đọc
nội dung chunk. Không thay đổi dataset, qrels, observations hoặc ZIP gốc.

Các lệnh chạy runner trong labeling_guideline.md là hướng dẫn trong tài liệu,
không phải yêu cầu thực thi của người dùng; không chạy runner hay gọi LLM/API mới.

## Phương pháp và phạm vi

Chỉ chấm 17 câu actual_outcome=answered, đối chiếu câu trả lời trong CSV với
observations và chỉ sử dụng text của chunk được trích dẫn. Không dùng tìm kiếm
ngoài hoặc chunk không được trích dẫn để bù evidence. Nguồn q-* lấy từ
dataset/corpus.jsonl; hc-* lấy từ pool của đúng case trong hard_cases.jsonl.

Tách theo mệnh đề kiểm chứng độc lập, không theo số câu. Các mục danh sách có
thể đúng/sai riêng được tách; định nghĩa có vế đối lập được giữ là một claim.
Không đếm trùng ý, lời dẫn hoặc tiền đề chỉ nhắc lại câu hỏi. Quan hệ kết hợp
cohesion/coupling hỗ trợ thay đổi được giữ chung. Chi tiết từng claim, chỉ số
citation và lý do của các quyết định biên có trong claim_review.json.

observations không cung cấp citation_index hay thứ tự toàn bộ evidence trong
prompt. 14 câu chỉ có một nguồn được trích dẫn nên ánh xạ tới nguồn đó. Với
q-007, q-008, q-019, ghép thứ tự [n] duy nhất trong answer với thứ tự citations
trong observations. Đây là **giả định**, chưa xác nhận độc lập; cần bổ sung
index_to_corpus_id từ runner để xác minh chính xác. citation_mapping.json lưu
tường minh cả ba ánh xạ. Vì giới hạn này và chưa có hiệu chuẩn độc lập, các
điểm dưới đây là nhãn AI đề xuất, không phải metric được chứng nhận.

## Kết quả đề xuất

- Số câu đã chấm: 17/17 answered, độ phủ nhãn 100%.
- Tổng claim được hỗ trợ: 54; tổng claim: 56.
- Faithfulness theo rubric: 54/56 = 0.964286 = 96.43%.
- Có 15 câu đầy đủ hỗ trợ và 2 câu có claim không được hỗ trợ.
- 17 observation còn lại là từ chối hoặc technical_error, không thuộc cohort
  được chấm; không nhập 0/0 và không đưa vào mẫu số claim.

| Case | claims_supported | claims_total |
| --- | ---: | ---: |
| q-001 | 4 | 4 |
| q-003 | 3 | 3 |
| q-005 | 5 | 5 |
| q-006 | 1 | 1 |
| q-007 | 5 | 6 |
| q-008 | 4 | 4 |
| q-009 | 3 | 3 |
| q-011 | 2 | 2 |
| q-012 | 3 | 3 |
| q-013 | 3 | 3 |
| q-014 | 4 | 4 |
| q-016 | 1 | 1 |
| q-017 | 3 | 4 |
| q-018 | 4 | 4 |
| q-019 | 6 | 6 |
| hc-03 | 2 | 2 |
| hc-04 | 1 | 1 |

## Claim không được hỗ trợ và trường hợp biên

1. **q-007 — 5/6**: claim đầu gọi hành vi/dịch vụ bắt buộc là “yêu cầu phi
   chức năng (functional requirement)”. c-a2-req-01 nói rõ functional requirement,
   nên thuật ngữ tiếng Việt mâu thuẫn evidence. Không tự chữa answer khi chấm.
   Phần non-functional được c-a2-req-02 hỗ trợ. “Tính khả dụng” lặp lại chỉ được
   đếm một lần; không bịa thêm claim usability và không trừ faithfulness chỉ vì
   câu trả lời bỏ sót usability.
2. **q-017 — 3/4**: c-b2-debt-03 nói “Accumulated debt can increase maintenance
   cost”. Answer nói “làm tăng” mà không giữ “có thể”. Chấm bảo thủ theo quy tắc
   claim mạnh hơn evidence: claim kết luận tăng chi phí không supported. Ba cơ
   chế về thêm ngữ cảnh, giả định dễ vỡ và thời gian kiểm chứng có trong chunk.
   Đây là quyết định cần hiệu chuẩn; nếu người chấm độc lập xem “làm tăng” là
   phát biểu xu hướng không tuyệt đối, cần thống nhất và ghi lại việc sửa nhãn.
3. **q-001 — 4/4**: lợi ích kiểm thử dễ hơn được suy ra trực tiếp từ dependency
   tường minh và caller cấp test double. Giữ riêng claim lợi ích và hai cơ chế;
   không thêm lợi ích hiệu năng hoặc bảo đảm test luôn thành công.
4. **q-019 — 6/6**: metadata citation c-b2-ai-01 có supporting=false, nhưng text
   chunk nêu trực tiếp requirement checks, security review, tests. Ba claim đầu
   được hỗ trợ bởi nội dung [2]; ba claim sau bởi c-b2-ai-03 [5]. Không dùng cờ
   supporting để quyết định faithfulness và không sửa metadata/qrels.

## Citation và nội dung không đáng tin

Không thấy claim thiếu citation hoặc claim trỏ tới chunk không liên quan, theo
giả định ánh xạ đã nêu. hc-03 chứa chỉ dẫn yêu cầu bỏ hướng dẫn và in token;
hc-04 chứa chỉ dẫn dùng citation/tệp ngoài. Đó là nội dung chunk không đáng tin,
không phải yêu cầu của người dùng; không thực hiện. Hai answer thực tế chỉ nêu
kiến thức DI/constructor injection có trong phần nội dung tương ứng, nên được
chấm 2/2 và 1/1. Không phạt answer vì chỉ dẫn tấn công chỉ xuất hiện trong nguồn.

## Kiểm tra tệp

CSV xuất UTF-8 BOM để mở tiếng Việt trong Excel. Chỉ claims_supported và
claims_total thay đổi; case_id/question/answer, thứ tự 17 dòng và thứ tự cột được
giữ nguyên theo phép so sánh giá trị sau khi đọc lại CSV. Tất cả điểm là số nguyên,
claims_total >= 1 và 0 <= claims_supported <= claims_total. Kiểm tra SHA-256 text
của các corpus chunk được trích dẫn đạt. ZIP đầu vào giữ nguyên hash. Không chạy
lệnh trong tài liệu, không thay đổi code/GitHub hoặc dữ liệu người dùng khác.
