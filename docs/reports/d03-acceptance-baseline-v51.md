# D03 acceptance baseline v5.1

Source: Leader instruction D03 / v5.1, sections 3–9. This is the approved reconstructed acceptance baseline, not the historical MASTER PROMPT. It preserves the 108 IDs and does not supersede stricter approved policy. The historical matrix remains in the evidence report.

| Gate | Approved reconstructed definition |
|---|---|
| T01 | MongoDB schema, collections, indexes và initialization phù hợp. |
| T02 | Luồng queue → S3/MinIO → extraction → MongoDB → ACK hoạt động thực tế. |
| T03 | PDF nhiều trang, văn bản tiếng Việt và trang trống được xử lý đúng contract. |
| T04 | PDF lỗi, rỗng hoặc không có text được phân loại đúng. |
| T05 | Lỗi giữa quá trình ghi không tạo partial extracted pages trái policy. |
| T06 | Process crash trước commit được recovery an toàn. |
| T07 | Process crash sau commit nhưng trước ACK không tạo side effect trùng. |
| T08 | Unknown database commit outcome được đối soát. |
| T09 | Redis unavailable được xử lý an toàn. |
| T10 | MongoDB unavailable được xử lý an toàn. |
| T11 | S3/MinIO unavailable được xử lý đúng retry policy. |
| T12 | Retry exhaustion tạo terminal decision đúng. |
| T13 | DLQ publication failure không dẫn đến ACK sớm. |
| T14 | Lost publication response được reconciliation và dedup đúng policy. |
| T15 | Redelivery không tạo duplicate committed side effects. |
| T16 | Tenant, document và version isolation. |
| T17 | Verified tenant mismatch được quarantine đúng. |
| T18 | Verified stale version không được extraction. |
| T19 | Verified deleted document không được extraction. |
| T20 | Missing document không bị suy diễn thành deleted. |
| T21 | Future version được retry/reconcile có giới hạn. |
| T22 | Lifecycle race không làm stale worker commit trái policy. |
| T23 | Audit được lưu bền vững trước ACK theo nghĩa vụ tương ứng. |
| T24 | Retry delays 5/15/30/60 giây và tối đa năm execution attempts. |
| T25 | Document giữ PROCESSING sau extraction thành công. |
| T26 | Full regression trên integration candidate cuối cùng đạt. |
| T27 | Message chưa đủ điều kiện không chặn toàn bộ queue. |
| T28 | Attempt budget không reset sau restart. |
| T29 | Lua/MULTI hoặc publication mechanism xử lý partial side effects an toàn. |
| T30 | Quarantine payload tối thiểu, đúng ACL. |
| T31 | SKIPPED semantics tương thích lifecycle và public contract. |
| ACL01 | Producer được ghi đúng source stream được phép. |
| ACL02 | Producer không được truy cập quarantine trái quyền. |
| ACL03 | Worker có đúng quyền đọc, claim và ACK source stream. |
| ACL04 | Worker được ghi quarantine/DLQ theo policy. |
| ACL05 | Worker không được đọc quarantine/DLQ. |
| ACL06 | Worker không có administrative permissions trái policy. |
| ACL07 | Security operator được đọc các stream được phê duyệt. |
| ACL08 | Security operator không được sửa dữ liệu ngoài quyền. |
| ACL09 | Security operator không được ACK source message trái policy. |
| ACL10 | Unauthorized identity bị từ chối. |
| ACL11 | Default/no-auth access bị từ chối theo cấu hình. |
| ACL12 | Lua, transaction và dedup chỉ sử dụng quyền/key cần thiết. |
| ACL13 | ACL được bảo toàn sau restart. |
| ACL14 | Publication failure thực tế không dẫn đến ACK. |
| ACL15 | Quarantine payload không chứa dữ liệu nhạy cảm không cần thiết. |
| ACL16 | Duplicate publication được kiểm soát đúng policy. |
| ACL17 | Không thể bypass ACL bằng lệnh hoặc đường truy cập gián tiếp. |
| H01 | Legacy/unknown pending không chặn message hợp lệ mới. |
| H02 | Eligible pending không bị starvation. |
| H03 | Không busy-loop khi message chưa đủ điều kiện. |
| H04 | Pending recovery an toàn sau restart. |
| H05 | Scan, claim và reconciliation không cấp attempt sai. |
| H06 | Recovery sử dụng đúng ACL tối thiểu. |
| H07 | Redis delivery count cao không tự reset hoặc tiêu thụ application budget, không ACK trái policy. |
| A01 | Durable registration và logical job identity tồn tại trước allocation. |
| A02 | Duplicate delivery không tạo ngân sách mới. |
| A03 | Redis delivery count độc lập application attempt count. |
| A04 | Database unavailable trước reservation không cho phép extraction trái policy. |
| A05 | Lost reservation commit response được reconciliation. |
| A06 | Crash sau reservation không reset attempt đã cấp. |
| A07 | Process restart giữ nguyên durable attempt history. |
| A08 | Concurrent consumers không cấp hai ownership hợp lệ cho cùng lượt. |
| A09 | Expired lease và stale owner bị fencing. |
| A10 | Retry deadlines được thực thi đúng. |
| A11 | Không cấp attempt thứ sáu. |
| A12 | Legacy/unknown provenance không được tự tạo registration hoặc budget. |
| A13 | Unresolved message không làm đình trệ queue. |
| A14 | Terminal redelivery không chạy lại committed extraction trái policy. |
| A15 | Duplicate logical publication không tạo job hoặc budget độc lập. |
| A16 | Version/deletion race được bảo vệ tại transaction boundary. |
| A17 | Unknown outcome được reconciliation có giới hạn, có alert phù hợp và không busy-loop. |
| P01 | Có evidence tái hiện vấn đề persistence/AOF gốc trên môi trường được kiểm soát. |
| P02 | Candidate fix được kiểm chứng bằng phép thử tương ứng. |
| P03 | Source stream được bảo toàn đúng persistence policy. |
| P04 | Pending entries và consumer group state được bảo toàn hoặc đối soát đúng. |
| P05 | Quarantine persistence đúng. |
| P06 | DLQ persistence đúng. |
| P07 | Dedup state được bảo toàn đúng policy. |
| P08 | Lua/MULTI hoặc publication mechanism replay an toàn. |
| P09 | Không xuất hiện lỗi AOF replay thuộc failure mode đã biết trong phép thử tương ứng. |
| P10 | Default/no-auth access vẫn bị từ chối. |
| P11 | Worker vẫn không được đọc quarantine/DLQ. |
| P12 | Security operator giữ đúng quyền. |
| P13 | Producer và unauthorized identities không được truy cập ngoài ACL. |
| P14 | Graceful restart được kiểm chứng. |
| P15 | Controlled process crash được kiểm chứng. |
| P16 | AOF rewrite được kiểm chứng. |
| P17 | Fsync loss windows và ambiguous publication outcome được xử lý theo policy. |
| P18 | WAITAOF durability confirmation sử dụng đúng physical connection. |
| P19 | Audit, terminal publication và queue state được reconciliation nhất quán. |
| P20 | Evidence Master và dữ liệu nguồn lịch sử không bị thay đổi. |
| M01 | MongoDB replica set transaction thực tế. |
| M02 | Collection/index initialization đúng. |
| M03 | Unique constraints và logical identity enforcement. |
| M04 | Transaction rollback không để lại partial state trái policy. |
| M05 | Lifecycle race được bảo vệ bằng actual transactional fencing. |
| M06 | Transient transaction error được retry có giới hạn và không tạo side effect trùng. |
| M07 | UnknownTransactionCommitResult được reconciliation đúng. |
| M08 | Durable state tồn tại sau restart. |
| M09 | Ownership fencing và stale writer protection. |
| M10 | Identity/ObjectId compatibility đúng contract. |
| M11 | BSON và transaction size limits được xử lý phù hợp. |
| M12 | Không tái đưa PostgreSQL runtime vào Document Service. |
| M13 | Upload regression và public contract được bảo toàn. |
| M14 | Tenant isolation. |
| M15 | Durable publication intent và reconciliation. |
| M16 | Multi-node primary stepdown/failover được kiểm chứng, giữ durability và fencing. |
