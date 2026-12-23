# Test: Hợp đồng quản trị Tenant + test gateway (mục 1)

- Plan: `docs/plans/2026-12-23/tenant-management-contract.md`
- Diff: nhánh `docs/tenant-management-contract` so với `origin/main` @ `40e37cc`
- Môi trường: Node 22 (`node_modules` mượn qua symlink, đã gỡ), Python 3 + PyYAML (kiểm cấu trúc)

## Lệnh đã chạy
| Lệnh | Kết quả |
| - | - |
| Tái hiện chuỗi `express.json` + `multer().none()` + Joi (express 5.3.0, multer 2.5.0) | JSON 200, multipart 200, form-urlencoded 400 `"value" is required` |
| Kiểm cấu trúc hợp đồng (Python): `$ref` trỏ đúng, operationId duy nhất, path params khớp placeholder, mọi operation có 200/403 | OK, 24 operation; 5 operation không body đúng với code (delete/revoke/resend) |
| `node --test test/gateway-tenant-course-config.test.js` | 6/6 pass |
| Mutation: bỏ `enroll` khỏi regex Kong | **FAIL** như mong đợi |
| Mutation: đổi path `students` → `roster` trong hợp đồng | **FAIL** như mong đợi |
| Mutation: hợp đồng ghi `DELETE` cho xóa tenant (code là PATCH) | **FAIL** như mong đợi ("has no handler") |
| `node --test` gateway-tenant-course, gateway-auth, gateway-chat, operations, notifications, tenant-course-contract, ci-approved-d03-scope | 58/58 pass |
| Scope check (trước pin) | "Outside dependency scope: contracts/openapi/tenant-management.v1.yaml" → đã pin; sau pin OK |

## Sau fix review
| Lệnh | Kết quả |
| - | - |
| Tái hiện multipart `quota[maxUsers]=5` (express 5.3 + multer 2.5 + Joi) | 200, `quota: {maxUsers: 5}` |
| Kiểm cấu trúc hợp đồng (refs, 24 operation; accept không có 404; mọi operation có 500/503; operation có body có 413) | OK |
| `node --test test/gateway-tenant-course-config.test.js` | 6/6 |
| Mutation: xóa `students` khỏi hợp đồng (chiều ngược) | **FAIL** như mong đợi |
| Node 7 file gateway/contract/scope (sau pin lại) | 58/58 |

## Acceptance criteria
| AC | Trạng thái | Bằng chứng |
| - | - | - |
| AC1 | pass | test: 24 operation, mỗi operation + OPTIONS → đúng `tenant-management-service` |
| AC2 | pass | test đối chiếu `router.<method>("path")` trong 3 route file |
| AC3 | pass | test: my-tenants, {t}/detail, list, detail/{id}, stats/{id}, account-admin, biến thể sai → không route nào |
| AC4 | pass | test: mutation có `origin` + `csrf`, GET không có `csrf` |
| AC5 | pass | 58/58 |

## Giới hạn
- Không chạy request thật qua Kong/tenant-service (không đụng stack đang chạy). Hình dạng response lấy từ đọc controller/service, không từ phản hồi thật.
- Repo không có validator OpenAPI chung; chỉ kiểm cấu trúc bằng script.

## Overall: PASS
