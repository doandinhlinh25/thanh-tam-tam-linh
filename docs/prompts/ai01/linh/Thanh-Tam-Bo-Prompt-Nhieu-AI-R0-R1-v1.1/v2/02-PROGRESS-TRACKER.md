# DATA progress tracker

> **Ghi chú trạng thái (16/12/2026):** Đã cập nhật D03 và D04 theo các PR đã merge. Các dòng D01, D02 và APPROVAL chưa có bằng chứng trong repo nên giữ nguyên; D05–D10 vẫn khóa.

Repository: `https://github.com/doandinhlinh25/thanh-tam-tam-linh`  
Target branch: `Linh` (đã cũ; tích hợp vào `main` qua PR)  
Mode: **STRICT SEQUENTIAL — no parallel agents, tasks, worktrees, or sessions**

## Quy tắc dùng

Chỉ cập nhật một dòng sau khi prompt đó kết thúc. Ghi SHA và bằng chứng; không đánh dấu PASS bằng suy đoán. Chỉ người phụ trách DATA/người dùng được quyền qua gate bằng phản hồi rõ ràng `APPROVED: Dxx`.

| ID | Trạng thái | SHA | Bằng chứng/artefact | Gate/người duyệt/ngày |
|---|---|---|---|---|
| D01 SCOUT | NOT STARTED | — | — | SCOUT: pending |
| D02 PLAN/CONTRACT | LOCKED | — | Phụ thuộc D01 | PLAN: pending |
| APPROVAL | LOCKED | — | Phụ thuộc D02 | Chưa có chấp thuận |
| D03 Extraction | MERGED | `e86fec3` | PR #51; `docs/handoffs/2026-12-15-d03-incremental-main.md` | Leader chấp thuận, 2026-12-15 |
| D04 Chunking | MERGED | `a4006a6` | PR #54; `docs/handoffs/2026-12-16-d04-chunking.md` | Leader duyệt model/tokenizer, 2026-12-16 |
| D05 Embedding | LOCKED | — | Phụ thuộc D04 | COOK: pending |
| D06 Vector indexing | LOCKED | — | Phụ thuộc D05 | COOK: pending |
| D07 ACL/Lifecycle | LOCKED | — | Phụ thuộc D06 | COOK: pending |
| D08 Search API | LOCKED | — | Phụ thuộc D07 | COOK: pending |
| D09 TEST/REVIEW | LOCKED | — | Phụ thuộc D08 | TEST/REVIEW: pending |
| D10 HANDOFF | LOCKED | — | Phụ thuộc D09 | HANDOFF: pending |

## Quyết định đang chờ

| Quyết định | Người/bên cần xác nhận | Trạng thái | Bằng chứng |
|---|---|---|---|
| Endpoint và request/response/OpenAPI | DATA + Tâm/Retrieval | Chưa xác minh | — |
| Embedding model, revision, dimension, normalization | DATA + Model AI | Chưa xác minh | — |
| Vector DB, metric và index configuration | DATA + kiến trúc | Chưa xác minh | — |
| Quyền hiện hành và lifecycle document/version | DATA + Auth/Document | Chưa xác minh | — |
| Score/rank/tie, Candidate-K | DATA + Retrieval | Chưa xác minh | — |
| Error, deadline, timeout, cancellation | DATA + Retrieval | Chưa xác minh | — |

## Cổng dừng

`BLOCKED` ở bất kỳ dòng nào sẽ khóa tất cả dòng sau nó. Không đổi trạng thái các nhiệm vụ khóa cho đến khi blocker được giải quyết và gate được duyệt rõ ràng.

