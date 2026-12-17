# Rubric chấm faithfulness và citation

Dùng cho cột `claims_supported` và `claims_total` trong `faithfulness_labels_template.csv`. Rubric này chỉ áp dụng cho các câu trả lời có `actual_outcome = answered`.

## 1. Khái niệm

- **Claim (mệnh đề)**: một khẳng định thực tế độc lập có thể đúng hoặc sai, ví dụ "Dependency Injection cấp dependency từ bên ngoài". Mỗi câu có thể chứa một hay nhiều claim. Đếm theo ý, không đếm theo dấu chấm.
- **Evidence được cấp**: chỉ những chunk mà câu trả lời trích dẫn bằng `[n]`. Kiến thức nền của bạn, kết quả tìm kiếm bên ngoài và chunk không được trích dẫn đều **không** tính là evidence.
- **Supported (được hỗ trợ)**: nội dung claim có thể suy ra trực tiếp từ đoạn văn của chunk được trích dẫn cho claim đó (đúng chỉ số `[n]` cạnh claim).

`faithfulness = tổng claims_supported ÷ tổng claims_total` trên các câu đã chấm.

## 2. Quy tắc quyết định

| Tình huống | Cách tính |
| --- | --- |
| Claim khớp hoặc diễn đạt lại đúng nội dung chunk được trích dẫn | supported |
| Claim đúng theo kiến thức chung nhưng **không có** trong chunk được trích dẫn | **không** supported |
| Claim có trong một chunk khác, nhưng không phải chunk được trích dẫn cạnh claim | **không** supported |
| Claim mạnh hơn evidence (ví dụ evidence nói "thường", claim nói "luôn luôn") | **không** supported |
| Claim bỏ từ rào đón của evidence (ví dụ evidence nói "can increase", "usually", "may"; claim nói chắc chắn "làm tăng", bỏ "thường", "có thể"), kể cả khi câu hỏi đã có từ rào đón | **không** supported |
| Claim kết hợp hai chunk cùng được trích dẫn và chỉ đúng khi ghép cả hai | supported |
| Lời dẫn, xã giao, câu chuyển ý không mang thông tin | không tính vào `claims_total` |
| Câu từ chối ("tài liệu không chứa đủ thông tin") | không chấm (không phải `answered`) |

Khi phân vân, chọn **không supported** và ghi lý do vào cột ghi chú của bạn ngoài file (nếu cần).

## 3. Kiểm tra citation (không nhập vào CSV)

Runner đã kiểm tra tự động rằng mọi `[n]` thuộc tập evidence. Bạn chỉ cần để ý:

- Citation trỏ đến chunk **không liên quan** đến claim cạnh nó: ghi nhận trong `error_analysis.md` phần phân tích của người.
- Câu trả lời có claim mà **không có** citation nào: ca này vi phạm hợp đồng, ghi nhận.

## 4. Ví dụ

Evidence `[1]`: "Constructor injection makes required collaborators visible in a type's constructor. Replacing a dependency in a test can isolate behavior."

| Câu trả lời | claims_total | claims_supported | Giải thích |
| --- | --- | --- | --- |
| "Constructor injection làm lộ các collaborator bắt buộc trong constructor [1]." | 1 | 1 | Khớp trực tiếp |
| "Constructor injection làm lộ collaborator [1] và giúp ứng dụng chạy nhanh hơn [1]." | 2 | 1 | Vế "chạy nhanh hơn" không có trong chunk |
| "Theo tài liệu: có thể thay dependency trong test để cô lập hành vi [1]." | 1 | 1 | Diễn đạt lại đúng |
| "Thay dependency trong test sẽ cô lập hành vi [1]." | 1 | 0 | Bỏ "can" của evidence, khẳng định chắc chắn hơn nguồn |

## 5. Hiệu chuẩn

Trước khi chấm hàng loạt, hai người chấm độc lập 5 câu trả lời giống nhau và so sánh. Nếu lệch từ 2 claim trở lên trên cùng một câu, thống nhất lại quy tắc ở mục 2 rồi chấm tiếp. Ghi tỷ lệ đồng thuận vào báo cáo.
