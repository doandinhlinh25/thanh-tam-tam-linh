# Test: Đưa người dùng vào tổ chức (mục 1.3–1.5)

- Plan: `docs/plans/2026-12-23/tenant-onboarding.md`
- Diff: nhánh `feat/tenant-onboarding` (đã merge `origin/main` @ `96aff71`, gồm #98) so với `origin/main`
- Môi trường: Node 26 (worktree `npm ci`), `mongodb-memory-server` Mongo 7.0.24 (cache), stack local `minhtam-main-live` (chỉ đọc)

## Lệnh đã chạy
| Lệnh | Kết quả |
| - | - |
| `npm run build`, `npm run typecheck` | pass |
| `npm run test:platform` (có test mới `Onboarding: …`) | 16/16 pass |
| Mutation: `set_password` dùng lại `ACTION_TOKEN_SECONDS` | **FAIL** như mong đợi |
| Mutation: bỏ ngoại lệ lời mời owner do platform phát hành khi accept | **FAIL** như mong đợi |
| Mutation: student thấy email giảng viên | **FAIL** như mong đợi |
| `npm test` lần 1 | fail ở `SEC01 dependency exceptions require exact reviewed blobs` (chưa pin `tenant.service.ts`) → đã pin |
| `npm test` lần 2 | fail `manager reads and maintains draft or archived courses…` (`internal.integration.test.ts` stub Auth chưa có `getAccounts` → 503) → đã stub, `test:tenant-quota-policy` 31/31 |
| `npm test` sau khi merge `main` (#98) | pass toàn bộ 13 nhóm (77, 4, 1, 16, 41, 9, 7, 9, 15, 3, 3, 19, 31 test; 0 fail) |
| `node --test test/gateway-tenant-course-config.test.js` | 6/6 |
| Scope check `check-auth-scope.sh` | OK (pin `tenant.service.ts` mới, cập nhật pin hợp đồng) |

## Kiểm tra trên stack đang chạy (T7, chỉ đọc)
Chạy tạm `onb-auth`, `onb-tenant` từ image của stack với code mới (mount chỉ đọc, cùng network nội bộ và biến môi trường của container đang chạy; không gửi mail, không ghi dữ liệu; đã dừng và xóa file env/cookie tạm). Đăng nhập bằng tài khoản giảng viên thử qua `127.0.0.1:8080`.
| Gọi | Kết quả |
| - | - |
| `GET courses/detail/{course1}` (giảng viên) | 200; 2 lecturer, mỗi người có `account.fullName` và `account.email` |
| `GET courses/{course1}/students` (giảng viên được phân công) | 200; 2 sinh viên, cả 2 có `account` với email |
| `GET members/list` (giảng viên) | 403 (đúng quyền) |
| `POST /internal/account/lookup-many` (2 id thật + 1 id lạ) | 200; 2 tài khoản; khóa `id, email, fullName, status` |
| `lookup-many` sai token | 401 |

## Sau fix review (vòng 1)
| Lệnh | Kết quả |
| - | - |
| `npm run test:platform` (test Onboarding mở rộng: `account: null`, hạn `password_reset` ≤ 30 phút, bù trừ khi gửi mail lỗi + tạo lại cùng code, phát hành lại lời mời owner: 403 cho người không phải platform, token cũ bị vô hiệu, 409 khi đã có owner) | 16/16 pass (lần đầu fail do test lấy link đặt mật khẩu cũ — phát hành lại tạo link mới, hành vi đúng; đã sửa test) |
| Mutation: bỏ bước xóa tenant khi bù trừ | **FAIL** như mong đợi |
| `npm test` toàn bộ (13 nhóm) + `npm run typecheck` | pass; 0 fail |
| `node --test test/gateway-tenant-course-config.test.js` (25 operation) | 6/6 |
| Scope check (pin lại hợp đồng, `tenant.service.ts`, thêm `routes/admin/tenant.route.ts`) | OK |

## Sau fix review (vòng 2)
| Lệnh | Kết quả |
| - | - |
| `npm run test:platform` (thêm: 2 lần phát hành lại đồng thời → đúng 1 lời mời owner pending; tenant `inactive` → 409; lời mời owner cũ khi tenant đã có owner → 409) | 16/16 pass |
| Mutation: bỏ chốt "tenant đã có owner" khi accept lời mời platform | **FAIL** như mong đợi |
| `npm test` toàn bộ + `npm run typecheck` | pass; 0 fail |
| Gateway test | 6/6 |
| Scope check (pin lại hợp đồng, `tenant.service.ts`, `tenant.route.ts`) | OK |

## Bổ sung: route đọc qua Kong và merge #115
Người dùng yêu cầu bổ sung route Kong cho các API chưa đi qua gateway. Đã thêm route `tenant-management-reads` (GET/HEAD/OPTIONS) cho `my-tenants`, `{tenantId}/detail`, `list`, `detail/{id}`, `stats/{id}`; hợp đồng 30 operation. `main` có #115 (tên thành viên) trùng mục 1.3 → giữ bản #115, bỏ phần trùng của nhánh này.
| Lệnh | Kết quả |
| - | - |
| `npm test` toàn bộ (sau merge #115) + build + typecheck | pass; 0 fail (13 nhóm) |
| Gateway test (30 operation, chiều ngược, route nội bộ không mở) | 6/6 |
| Node test Kong/hợp đồng/scope | 59/59 |
| Platform test: route đọc qua prefix `/api/v1/admin` (list/detail/stats cho platform, 403 cho owner; my-tenants có `role`; `{tenantId}/detail` có `role`) | pass |
| **Kong thật (tạm `onb-kong` với `kong.yml` của nhánh, trên network gateway của stack)** | `my-tenants` 200, `{tenantId}/detail` 200 (giảng viên thử); `list`/`stats`/`detail` 403 từ tenant-service (chỉ platform); `POST owner-invitation` 403 CSRF từ tenant-service (đã tới service); `account-admin/list` 404 Kong "no Route matched" (đúng, không mở) |
| Kong đang chạy của stack | không đổi (dùng `kong.yml` của worktree FE; route `owner-invitation` có khi FE đồng bộ `main`) |

## Sau review vòng 4
| Lệnh | Kết quả |
| - | - |
| Platform test: `my-tenants` và `{tenantId}/detail` không có trường nội bộ; student không có `plan`/`quota`, owner có; tên giảng viên "Onb Lecturer" hiện `{fullName}` không email cho owner và student | pass |
| Mutation: `my-tenants` trả document thô | **FAIL** như mong đợi |
| `npm test` toàn bộ + build + typecheck | pass; 0 fail (13 nhóm) |
| Scope check (pin lại hợp đồng, `tenant.service.ts`) | OK |

## Acceptance criteria
| AC | Trạng thái | Bằng chứng |
| - | - | - |
| AC1 | pass | test + live: `members/list` có `account` |
| AC2 | pass | test: students có email; lecturers: owner thấy email, student chỉ `fullName`; live: lecturer thấy email |
| AC3 | pass | test: 401 sai token, 400 với 0/101/trùng id, bỏ id lạ, không có `password`/`authVersion`; live |
| AC4 | pass | test đọc mail SMTP giả: tên tổ chức, "sinh viên", "đặt mật khẩu", URL |
| AC5 | pass | test: `action_tokens.expiresAt - createdAt` ≈ 24 giờ; mutation |
| AC6 | pass | test: 400 khi có cả `ownerId`+`ownerEmail`, 403 khi không phải platform admin, tenant 0 membership, đặt mật khẩu → đăng nhập → accept → `tenant_owner`, settings 200, token dùng lại → 403 |
| AC7 | pass | gateway test 6/6 |
| AC8 | pass | `npm test` toàn bộ |

## Giới hạn
- Đường "Auth sập → 503" của danh sách chưa có test riêng (cơ chế dùng chung `AuthClient.call` đã có test hiện hữu).
- Kiểm tra live chỉ đọc; luồng ghi (ownerEmail, mời) không chạy trên stack vì stack không cấu hình SMTP cho tenant và để tránh ghi dữ liệu.

## Overall: PASS
