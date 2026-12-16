# DATA progress tracker

Repository: `https://github.com/doandinhlinh25/thanh-tam-tam-linh`  
Target branch: `Linh`  
Mode: **STRICT SEQUENTIAL — no parallel agents, tasks, worktrees, or sessions**

## Quy tắc dùng

Chỉ cập nhật một dòng sau khi prompt đó kết thúc. Ghi SHA và bằng chứng; không đánh dấu PASS bằng suy đoán. Chỉ người phụ trách DATA/người dùng được quyền qua gate bằng phản hồi rõ ràng `APPROVED: Dxx`.

| ID | Trạng thái | SHA | Bằng chứng/artefact | Gate/người duyệt/ngày |
|---|---|---|---|---|
| D01 SCOUT | NOT STARTED | — | — | SCOUT: pending |
| D02 PLAN/CONTRACT | LOCKED | — | Phụ thuộc D01 | PLAN: pending |
| APPROVAL | LOCKED | — | Phụ thuộc D02 | Chưa có chấp thuận |
| D03 Extraction | LOCKED | — | Phụ thuộc APPROVAL | COOK: pending |
| D04 Chunking | LOCKED | — | Phụ thuộc D03 | COOK: pending |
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

