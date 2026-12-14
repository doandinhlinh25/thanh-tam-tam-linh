# Test PR 4 — Feedback review và consent shareForReview

**Ngày — 14/12/2026**

**Trạng thái — PASS**

**Mã công việc — 2026-12-13-frontend-feedback-review**

## Tóm tắt

Đã kiểm thử bản PR 4 trong worktree feat/frontend-feedback-review trên mốc PR 3 c50c34c3ebc41ef3e3e0e604ccc83df4e995ecca. Bộ frontend hiện đạt 288/288 Vitest và 67/67 Playwright. Nhóm hồi quy feedback chạy lặp thêm 48/48. Các kiểm tra Node, Docker Gateway, Chat và workspace Node gốc đạt sau khi chuẩn bị dependencies. Vòng hai phiên qua Kong xác nhận chia sẻ, khóa khi chuyển hội thoại, rút, danh sách mới rỗng và chi tiết cũ 404.

Lượt Test ban đầu chưa xác nhận nhánh chỉ đổi rating sau tải lại. Kiểm tra bổ sung trong Review đã chạy nhánh đó qua hai phiên trên cùng build. Backend giữ nguyên mã feedback, comment và khả năng hiển thị theo consent cũ. Sau đó mẫu được rút và khôi phục về riêng tư. Bằng chứng chi tiết nằm trong mục bổ sung AC04 và nhật ký .test-data/pr4/test-2026-12-14-feedback/ac04-review-check.log. Với phần bổ sung này, AC04 và kết quả tổng thể đạt PASS.

## Phạm vi và môi trường

- Mã nguồn được kiểm tra là 27 tệp frontend theo manifest SHA-256 tại .test-data/pr4/test-2026-12-14-feedback/pre-web.sha256. Tất cả 27 băm khớp ở cuối Test. Worktree có HEAD c50c34c và thay đổi PR 4 chưa commit. Không có staging.
- Lưu lượng live chỉ đi qua web local, Nginx và Kong local, dùng hai tài khoản cùng tổ chức và hai lượt mẫu tổng hợp. Không có thông tin người học thật. Hai lượt mẫu kết thúc ở trạng thái riêng tư, tổng hiển thị 0 và 0 snapshot chia sẻ.
- Bằng chứng đầu ra nằm trong .test-data/pr4/test-2026-12-14-feedback. Các thư mục build và log nằm ngoài vùng được Git theo dõi.
- Bản web ở http://localhost:5174/login vẫn trả HTTP 200. HTML, CSS, JavaScript đang phục vụ trùng build mẫu. Build mặc định không chứa ánh xạ lượt mẫu.
- Tại lần kiểm tra cuối còn 12 GiB RAM khả dụng trên 22 GiB, swap dùng 0. Mười container dịch vụ đang chạy. Auth, Tenant và Document có live/ready HTTP 200. Chat live 200, ready 503 với config=fail và mongodb=ok. MongoDB, Kong và web healthy. Hai container khởi tạo kết thúc mã 0. Retrieval và worker không chạy. Đây là máy thử local, chưa chứng minh tải AI hoặc môi trường dùng chung.

## Lệnh và kết quả

Lệnh web chạy trong apps/web trừ khi ghi khác.

| Lệnh | Kết quả | Bằng chứng |
| --- | --- | --- |
| npm run typecheck && npm test -- --run | PASS | TypeScript đạt. Vitest 20 tệp, 288/288 trong web-core.log. |
| npm run test:e2e -- --config playwright.workspace.config.ts | PASS | 46/46 Chromium, gồm luồng feedback, phân trang, Retry-After, bàn phím, responsive và các ca hồi quy mới. |
| npm run test:e2e | PASS | 7/7 ca demo. |
| npm run test:e2e -- --config playwright.auth.config.ts | PASS | 14/14 ca Auth. |
| npm run test:e2e -- --config playwright.workspace.config.ts feedback.fixture.spec.ts --workers=3 --repeat-each=2 | PASS | 48/48 lượt feedback lặp. |
| npm run build -- --outDir ../../.test-data/pr4/test-2026-12-14-feedback/build-check --emptyOutDir | PASS | Build mặc định. |
| npm run build -- --outDir ../../.test-data/pr4/test-2026-12-14-feedback/build-sample --emptyOutDir với ba cờ tính năng bật và hai lượt giả | PASS | Build local mẫu. Manifest chỉ có ở build mẫu. |
| node --test test/*.test.mjs | PASS có bỏ qua có điều kiện | 6 pass, 0 fail, 4 skip vì FE_GATEWAY_IMAGE chưa được đặt. |
| Docker build ảnh web thử rồi FE_GATEWAY_IMAGE=minhtam-web:pr4-test-20261214 node --test apps/web/test/gateway-deployment.test.mjs | PASS | 8/8 kiểm tra Gateway. Docker phát hai cảnh báo tên biến boolean VITE_REAL_AUTH_ENABLED trùng mẫu quy tắc nhận diện secret, không có giá trị bí mật trong build args. |
| node --test apps/web/test/live-auth-artifacts.test.mjs | PASS | 2/2. |
| bash .test-data/pr4/test-2026-12-14-feedback/chat-check.sh | PASS | 22/22 bài kiểm thử feedback/review trên Chat trong môi trường cô lập. |
| bash .test-data/pr4/test-2026-12-14-feedback/chat-scope.sh | PASS | 6/6 kiểm tra scope, quyền và liên kết. |
| npm ci --no-audit --no-fund | PASS | Cài dependencies theo lockfile, 213 package. |
| npm run build tại gốc kho | PASS | Build các workspace Node. |
| npm run typecheck && npm test tại gốc kho sau build | PASS | 94/94 bài kiểm thử Node qua sáu nhóm. |
| npm run typecheck tại gốc trước build workspace | BLOCKED, có đối chứng baseline | TypeScript báo thiếu output @saas/common và @saas/http. Lỗi giống trên worktree c50c34c khi dùng cùng dependencies, và hết sau npm run build. |
| opa test | SKIP | Máy không có lệnh opa. Không có thay đổi chính sách OPA trong diff. |
| lint và format riêng cho apps/web | SKIP | apps/web/package.json không khai báo script lint hoặc format. |

Vòng Kong được chạy bằng bash .test-data/pr4/test-2026-12-14-feedback/local-review.sh. Kịch bản mở hai phiên độc lập, xác minh nguồn hội thoại và môn, gửi đúng hai POST có CSRF, Origin và tenant header. Lệnh chia sẻ trả 200. Trong lúc yêu cầu rút đang chờ, mẫu thứ hai vẫn ghi được, còn mẫu thứ nhất bị khóa khi quay lại. Lệnh rút trả 200. Đọc chi tiết cũ trả 404, danh sách mới trả tổng 0 và 0 mục. Không có yêu cầu ghi ngoài hai POST, lỗi trang hoặc lưu comment thử. Kiểm tra trạng thái sau đó xác nhận hai mẫu còn riêng tư, không snapshot.

Các kiểm tra Chat chạy trên MongoDB tạm và dùng một số dependency giả lập. Không coi kết quả đó là kiểm thử tải Chat production. Bốn bài Node bị skip ở lượt đầu được chạy lại sau khi build Docker image và đều đạt trong bộ Gateway có điều kiện.

## Đối chiếu tiêu chí nghiệm thu

| AC | Kết quả | Căn cứ và giới hạn |
| --- | --- | --- |
| AC01 | PASS | Unit và browser kiểm tra cờ, demo, ẩn danh, origin và mapping mẫu. Build mặc định không chứa mapping. |
| AC02 | PASS | Hai phiên local đọc đúng hội thoại mẫu, chỉ có một biểu mẫu cho câu trả lời tương ứng. Unit/E2E kiểm tra phân trang và vai trò. |
| AC03 | PASS | Unit kiểm tra bắt buộc rating, biên 2.000 ký tự và ký tự Unicode. |
| AC04 | PASS | Trong bổ sung Review, sau reload học viên chỉ đổi rating. POST chỉ gồm rating. Phiên giảng viên đọc lại cùng feedback ID, comment cũ và quyền hiển thị theo consent; sau đó mẫu được rút, detail cũ 404 và trạng thái thử được khôi phục. Xem ac04-review-check.log. |
| AC05 | PASS | Browser kiểm tra xem lại, xác nhận, hủy, thay đổi làm hết xác nhận và focus. Vòng live chia sẻ mẫu qua bàn phím. |
| AC06 | PASS | Vòng Kong rút thành công, danh sách 0, chi tiết cũ 404. Unit kiểm tra giữ hoặc xóa comment có chủ ý. |
| AC07 | PASS | Chat integration và scope đạt 28 ca trong môi trường cô lập. Fixture kiểm tra không gửi thay thế khi lỗi. |
| AC08 | PASS | ReviewPage/unit/E2E kiểm tra lọc, phân trang, số liệu, ngày địa phương, tỷ lệ null và năm biên. |
| AC09 | PASS | Fixture kiểm tra mất quyền/404 và làm mới chi tiết. Vòng live xác nhận 404 sau rút và danh sách mới rỗng. |
| AC10 | PASS | Fixture kiểm tra thay đổi phiên, tenant, môn, hội thoại và yêu cầu đến muộn. |
| AC11 | PASS | Kiểm tra Origin, CSRF, X-Tenant-Id, no-store, cookie và giới hạn lưu trữ. Kịch bản live không ghi nhận thông tin nhạy cảm trong URL hoặc console. |
| AC12 | PASS | Fixture kiểm tra 4xx/5xx, nhấp đôi, Retry-After, yêu cầu không rõ kết quả, khóa qua điều hướng và không tự phát lại. |
| AC13 | PASS | UI render văn bản thuần. Fixture thử chuỗi markup, dữ liệu lớn, nguồn dài và không tạo liên kết tải. |
| AC14 | PASS với giới hạn | Playwright kiểm tra 390, 768, 1.440 px, keyboard, focus và contrast. Cook cuối có log kiểm tra Orca, tuy vậy chưa có xác nhận nghe âm thanh trực tiếp trong vòng Test này. |
| AC15 | PASS | Ghi lại hai phiên Kong, tình trạng dịch vụ, RAM, mẫu, mã HTTP và giới hạn Chat. |

## Bổ sung xác minh AC04 trong Review

Kiểm tra bổ sung chạy qua web local, Nginx và Kong với hai phiên Chromium, trên cùng build đã kiểm thử. Học viên chia sẻ mẫu 1 cùng comment, giảng viên xác nhận feedback ID và comment. Sau khi reload toàn trang học viên, thao tác tiếp theo chỉ đổi rating và POST 200 với body { rating: "negative" }. Phiên giảng viên đọc lại đúng feedback ID ở mức negative, comment vẫn giữ nguyên và mục vẫn hiển thị theo consent trước đó. Học viên chủ động xóa comment và rút chia sẻ, POST 200; danh sách mới có tổng 0, chi tiết cũ trả 404. Có đúng 3 POST feedback, không có lỗi trang hoặc ghi ngoài dự kiến. Hai mẫu tổng hợp trở lại riêng tư, không snapshot chia sẻ, không comment thử. Nhật ký đầy đủ tại .test-data/pr4/test-2026-12-14-feedback/ac04-review-check.log.

Lần gọi harness đầu dừng ở lỗi import Node trước khi mở trình duyệt và không gửi request nào. Harness đã được sửa và chạy lại đầy đủ thành công. Đây là bằng chứng bổ sung trong Review, tách biệt với vòng chạy Kong ban đầu của Test.

## Lỗi, đối chứng và cách xử lý

- Lần gọi typecheck trước khi npm ci báo tsc không tồn tại. Sau khi cài dependencies, typecheck trực tiếp trước build gặp output package nội bộ chưa được tạo. Cùng lỗi xuất hiện trên baseline PR 3 c50c34c. Build workspace trước rồi chạy typecheck và test đạt, nên không quy cho PR 4.
- Một số lần gọi helper ban đầu có đường dẫn tương đối sai và trả mã 127. Chạy lại từ root với đường dẫn rõ ràng đạt. Lần so sánh tệp phục vụ thiếu script phụ trợ cũng được thay bằng kiểm tra so sánh HTML/CSS/JS trực tiếp và đạt. Đây là lỗi gọi công cụ, không phải lỗi sản phẩm.
- Chat tests ghi cảnh báo deprecation từ OpenTelemetry/Starlette. Các test vẫn đạt. Không có lỗi test sản phẩm còn mở trong các lệnh thành công.
- Worktree PR 3 tạm thời dùng để đối chứng đã được gỡ sau khi kiểm tra. Không thay đổi implementation hay test nguồn trong Test. Không stage, commit, push hoặc mở PR.

## Khoảng trống và đề xuất

AC04 đã được xác minh trực tiếp qua Kong trong phần bổ sung Review và mẫu thử đã được khôi phục về riêng tư. Giới hạn còn lại là chưa nghe trực tiếp lời đọc bằng Orca; kết quả accessibility hiện dựa trên kiểm tra Chromium và nhật ký lời đọc tự động. Chat readiness vẫn 503 do chưa cấu hình LLM, nên chưa xác nhận pipeline AI hoàn chỉnh. Web local và các service feedback vẫn chạy để thử trực quan.

**Kết luận Test — PASS.** Các tiêu chí AC01–AC15 đạt trong phạm vi đã mô tả, gồm xác minh liên dịch vụ AC04 bổ sung. Các giới hạn môi trường và accessibility nêu trên không làm thất bại luồng feedback mẫu.
