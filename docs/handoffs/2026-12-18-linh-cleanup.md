# Handoff — 2026-12-18-linh-cleanup

## Task

Kiểm kê local và main, thu gọn công việc Linh. [Scout và bộ prompt L01–L09, H11–H13](../reports/2026-12-18/2026-12-18-linh-cleanup-scout.md).

## Approved decisions

Tiếp nối Scout, người dùng yêu cầu thực hiện nhiều giai đoạn liên tục. Brainstorm chọn một mục lục và từng prompt độc lập để tránh chạy lặp. Phạm vi xóa được phép là bộ prompt Linh cũ, không gồm BRD hay tài nguyên Git.

Người dùng cho phép thay bộ prompt cũ. Theo AGENTS.md trong phiên, lượt này giới hạn ở Scout. Chưa có quyết định xóa tài nguyên Git.

## Stage log

- [Review](../reports/2026-12-18/2026-12-18-linh-cleanup-review.md) APPROVE trong phạm vi tài liệu local. Chưa commit hoặc tích hợp.

- Brainstorm và Plan theo ủy quyền tiếp tục. [Kế hoạch](../plans/2026-12-18/linh-cleanup.md) trên 1975fa0. Main cập nhật b9139ef, hai phía riêng 15 và 54 commit.
- Cook T1 tạo 12 prompt và mục lục. T2 cập nhật README AI-01, phân công 03, README reference và link review upload. T3 bỏ 47 file cũ theo danh sách Git đã kiểm tra. Giữ lời trích lịch sử, chỉ chuyển liên kết có thể bấm. Không sửa service.
- [Test](../reports/2026-12-18/2026-12-18-linh-cleanup-test.md) PASS AC1–3. git diff --check đạt, git status giữ nguyên ba nhóm untracked ngoài docs.

18/12/2026 — Scout trên 1975fa0 và origin/main 6d4dc02. Bảo toàn D05 b060997. Bước đề xuất là Plan chuyển prompt và liên kết theo mục 7–8. Không chạy test.

## Resource Inventory

Phạm vi DELETE_APPROVED theo yêu cầu cho phép xóa bộ prompt cũ của Linh là 47 file Git tại 1975fa0 dưới docs/prompts/ai01/linh/Thanh-Tam-Bo-Prompt-Nhieu-AI-R0-R1-v1.1/ trừ reference/. Chỉ bỏ bản làm việc sau khi chuyển nội dung. Phục hồi từng đường dẫn từ SHA này. BRD và chỉ dẫn reference là KEEP.

Không tạo branch, worktree, backup, dữ liệu hay thư mục tạm. Hai tài liệu của nhiệm vụ do Codex soạn để bàn giao, giữ trong docs theo lịch sử dự án.

## Cleanup record

Sau Cook, 47 đường dẫn cũ DELETED_VERIFIED trên working tree theo git diff và kiểm kê file. Nguồn phục hồi 1975fa0. BRD còn nguyên. Không có tài nguyên tạm mới. Tài liệu nhiệm vụ và bộ prompt mới giữ theo vòng đời tài liệu repo. Dọn worktree và dữ liệu ngoài Git vẫn chỉ là đề xuất.

Không có tài nguyên tạm mới cần dọn. Các tài nguyên cũ được đánh giá sơ bộ ở mục 7, chưa phê duyệt thao tác xóa cụ thể.
