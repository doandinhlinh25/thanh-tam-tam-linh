# SaaS Platform

Repo dùng nhiều runtime theo service: Auth, Tenant và các skeleton platform
chạy Node.js/TypeScript qua npm workspaces; Document chạy Spring Boot/Java; Chat
chạy FastAPI/Python. Mỗi service có cấu hình build, môi trường, container và dữ
liệu riêng. `packages/common` chứa DTO/formatter kỹ thuật cho Node services;
`packages/http` chứa phần HTTP dùng chung trong các workspace Node. Quy ước
`index.ts` cùng các thư mục `controllers`, `services`, `repositories` và DTO chỉ
áp dụng cho Node services; service Java/Python giữ cấu trúc phù hợp runtime của
mình.

## Service boundaries

| Service | Trách nhiệm |
| --- | --- |
| Auth (`auth-service`) | Account, credential và session; hiện có backend MongoDB. `identity-service` còn là skeleton legacy, không phải nguồn danh tính thứ hai. |
| Tenant (`tenant-service`) | Tenant, membership, course, enrollment, phân công giảng viên và quota; hiện có backend MongoDB. |
| Document (`document-service`) | Đích kiến trúc sở hữu tài liệu, ingestion, chunks, embeddings và retrieval. Hiện đã có API upload; metadata vẫn ở PostgreSQL, file ở S3-compatible storage và event được gửi vào Redis. Worker và retrieval chưa hoàn chỉnh. |
| Chat (`chat-service`) | Đích kiến trúc sở hữu conversation, message, citation snapshot và feedback. Hiện có các thành phần Python cho RAG/evidence; route chat khóa an toàn cho đến khi có danh tính và quyền course tin cậy. Persistence hiện dùng PostgreSQL. |
| Billing (`billing-service`) | Service/database riêng trong thiết kế; `[LATER]`, chưa thuộc MVP. |
| Notification (`notification-service`) | Service/database riêng trong thiết kế; `[LATER]`, chưa thuộc MVP. |

Mỗi service sở hữu database và migration của mình. Các service trao đổi qua
API contract trong `contracts/openapi` hoặc event contract trong `contracts/events`, không chia sẻ entity,
repository hay truy cập trực tiếp database của nhau. Auth và Tenant đã có nghiệp vụ MongoDB, JWT, membership/course, invitation và quota.

### Kiến trúc đích và hiện trạng

[Tài liệu kiến trúc V4](docs/architecture/document.pdf) là thiết kế mục tiêu,
không phải bằng chứng rằng toàn bộ kiến trúc đã được triển khai. Trong thiết kế,
mỗi service có một database logic và runtime principal riêng; có thể đặt các
database trên cùng một MongoDB cluster nhưng không dùng chung database hoặc
credential. Document worker thuộc Document Service và dùng cùng database của
service này, không tạo database nghiệp vụ riêng.

Đích dữ liệu là `tt_auth_db`, `tt_tenant_db`, `tt_document_db` và `tt_chat_db`;
`tt_billing_db` và `tt_notification_db` chỉ dùng khi bật các service `[LATER]`.
PDF gốc được lưu ở S3/MinIO private; metadata, chunks và embeddings thuộc
Document; Redis Streams chỉ là transport cho ingestion events, không phải
business database. Tenant sở hữu authorization/quota theo tenant và course;
Document áp dụng ACL trước khi trả evidence cho Chat qua contract nội bộ.

Retrieval mục tiêu chỉ trả tài liệu có quyền hiện hành, trạng thái xử lý `READY`,
trạng thái xuất bản `PUBLISHED` và version/index đang hoạt động. Trạng thái xử
lý và trạng thái xuất bản là hai trục riêng. Liên service dùng API/event có
version, idempotency và bù trừ; không dựa vào transaction xuyên database.

Sổ tay [AI-01](docs/documents/AI01_Handbook_RAG_SaaS_Microservices_Custom_Auth_v2%20%281%29.md)
mô tả MVP RAG và phân biệt phần đã có với phần cần triển khai. Hiện trạng trong
repo khác một số phần của thiết kế đích: Document đang lưu metadata trong
PostgreSQL và mới xử lý upload; Chat dùng PostgreSQL và route course chat hiện
từ chối yêu cầu khi chưa có trusted authentication/authorization. Chưa có
Document worker/retrieval hoàn chỉnh hoặc luồng frontend nghiệp vụ nối API.
Auth hiện dùng JWT; gateway vẫn từ chối route bảo vệ cho đến khi có xác thực và
policy phù hợp.

## Phát triển

Tại thư mục gốc:

```powershell
npm ci
npm run build
npm run typecheck
npm test
```

Để chạy riêng một service, sao chép `.env.example` thành `.env` trong thư mục
service, sau đó chạy script `start` của workspace tương ứng. Ví dụ:

```powershell
npm run start --workspace @saas/identity-service
```

`PORT` là cổng Node.js lắng nghe. `HOST_PORT` chỉ dùng khi chạy Docker Compose.

## Containers

Khởi động gateway trước để tạo network `saas-gateway`, rồi khởi động toàn bộ
service Node.js:

```powershell
docker compose --env-file infrastructure/gateway/.env.example -f infrastructure/gateway/compose.yaml up --build -d
docker compose --env-file infrastructure/node/.env.example -f infrastructure/node/compose.yaml up --build -d
```

Có thể chạy riêng từng `services/<name>/compose.yaml` sau khi network đã có;
sao chép `.env.example` thành `.env` trong thư mục service trước khi chạy.
Gateway hiện từ chối các route bảo vệ theo mặc định cho đến khi có xác thực
đáng tin cậy và policy phù hợp.

## Cấu trúc hỗ trợ

- `templates/node-service-template`: mẫu tạo Node.js service mới.
- `docs/architecture`: ranh giới service và quyết định kiến trúc.
- `docs/development`: quy chuẩn TypeScript.
- `infrastructure/gateway`: Kong và OPA.

## Auth và Tenant trong cùng project

Code nằm tại `services/auth-service` và `services/tenant-service`, thuộc npm workspaces hiện có. Hai service là workspace của repository, dùng package-lock.json chung ở thư mục gốc.

Tại thư mục gốc: `npm ci`, `npm run build`, `npm run typecheck`, `npm test`.
Sao chép `.env.example` thành `.env` trong từng service, điền MongoDB và các secret.
MongoDB cần replica set hoặc Atlas cho transaction; Auth và Tenant dùng hai database riêng.
`AUTH_TENANT_TOKEN` phải giống nhau giữa hai service, còn `JWT_SECRET` chỉ nằm ở Auth.

Chạy lần lượt trong hai terminal:

```powershell
npm run start --workspace @saas/auth-service
npm run start --workspace @saas/tenant-service
```

Mặc định Auth cổng 4001, Tenant cổng 4002; `AUTH_SERVICE_URL=http://localhost:4001` khi chạy local.
Khi chạy Compose chung, Auth/Tenant đọc `.env` tương ứng và dùng DNS nội bộ auth-service. URI MongoDB trong container phải trỏ tới địa chỉ mà container truy cập được, không dùng localhost của máy host.

`/health` giữ response chung của main; `/health/live` và `/health/ready` bổ sung kiểm tra trạng thái.
API nghiệp vụ giữ luồng cookie/CSRF và JWT đã triển khai; xem README của từng service.
`npm run test:platform` chạy kiểm thử tích hợp Auth/Tenant bằng MongoDB replica set tạm và SMTP local.
`.env`, file build, node_modules và dữ liệu test không được commit hoặc đưa vào Docker build context.

## Môi trường thử Auth / Tenant / Document

Bộ cô lập cho Auth, Tenant, Document, MongoDB replica set, PostgreSQL, Redis và S3: [hướng dẫn chạy](infrastructure/sandbox/README.md). Chạy npm run sandbox:init, npm run sandbox:up và npm run sandbox:smoke từ thư mục gốc. Bộ này dùng mạng/volume và token riêng, không cần ghép vào saas-gateway.
