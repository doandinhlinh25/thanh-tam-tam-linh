# Test: API tệp gốc tài liệu môn học (mục 11)

- Plan: `docs/plans/2026-12-23/document-course-content.md`
- Diff: nhánh `feat/document-course-content` so với `origin/main` @ `40e37cc`
- Môi trường: JDK 21, Maven (`~/.m2`), replica set Mongo 7.0.24 tạm `127.0.0.1:27731`, Node 22 (`node_modules` mượn tạm qua symlink, đã gỡ)

## Lệnh đã chạy
| Lệnh | Kết quả |
| - | - |
| `mvn -o -q -f services/document-service/pom.xml compile` / `test-compile` | pass |
| `mvn -f services/document-service/pom.xml test -Dtest=DocumentOperationsMongoTest` | pass 24/24 |
| Mutation: bỏ bước đọc lại row sau khi đọc object | **FAIL** như mong đợi |
| Mutation: bỏ so checksum | **FAIL** như mong đợi |
| `mvn -f services/document-service/pom.xml test` (toàn bộ) | pass: 243 run, 0 failure, 0 error, 43 skipped (suite cần Redis/S3… tự skip) |
| `node --test test/gateway-auth-config.test.js test/gateway-chat-config.test.js test/gateway-tenant-course-config.test.js test/notifications-config.test.js test/operations-config.test.js test/ci-approved-d03-scope.test.js` | pass 54/54 (lần đầu test mới fail vì chính test không xử lý route Kong không có `methods`; đã sửa test) |
| YAML parse của `document-operations.v1.yaml` | OK; path mới có responses 200/400/401/403/404/409/503 |
| `git diff --cached --no-renames --name-only origin/main \| bash .github/scripts/check-auth-scope.sh` | OK (không cần pin) |

## Sau fix review
| Lệnh | Kết quả |
| - | - |
| `mvn ... test -Dtest=DocumentOperationsMongoTest` | pass 24/24 (thêm assert: `X-Actor-Delegation` → `ACCESS_DENIED` và không gọi Tenant; object thiếu trong storage → `DOCUMENT_STORAGE_UNAVAILABLE`) |
| `mvn -f services/document-service/pom.xml test` (toàn bộ, trên nội dung cuối) | pass: 243 run, 0 failure, 43 skipped |
| Node 6 file test cấu hình gateway/scope | pass 54/54; `operations-config` 14/14 trên nội dung cuối |
| scope check | OK (không cần pin; thay đổi CORS đã hoàn tác vì file bị pin) |

## Acceptance criteria
| AC | Trạng thái | Bằng chứng |
| - | - | - |
| AC1 | pass | assert bytes, `application/pdf`, inline, filename "Bài 6 - Tham lam.pdf", `no-store`, `nosniff`, CSP; `authorize` gọi 2 lần |
| AC2 | pass | 3 assert `RESOURCE_NOT_FOUND` (id lạ, course khác, tenant khác) |
| AC3 | pass | bytes bị sửa → `DOCUMENT_STORAGE_UNAVAILABLE` |
| AC4 | pass | hook trong lúc đọc: đổi version → `VERSION_CONFLICT`; tombstone → `RESOURCE_NOT_FOUND` |
| AC5 | pass | scope đổi → `ACCESS_DENIED`; query → `VALIDATION_FAILED`; byteSize > giới hạn / thiếu checksum → `DOCUMENT_SOURCE_MISSING` |
| AC6 | pass | `course document content is one exact HTTPS read route…` |
| AC7 | pass | Maven toàn bộ + Node 54/54 |

## Coverage gaps / giới hạn
- Không chạy e2e qua Kong thật/S3 thật (không đụng stack đang chạy; gateway e2e cần Docker).
- HEAD chỉ dựa vào hành vi chuẩn của Spring (GET mapping trả HEAD), không có test riêng.
- `document-r1` trong CI chạy test Mongo này với replica set.

## Overall: PASS
