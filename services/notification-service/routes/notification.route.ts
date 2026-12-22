import { Router, Request, ErrorRequestHandler } from "express";
import { HttpError } from "@saas/http";
import { failure, success } from "@saas/common";
import { exactFields } from "../dto/request/notification.request";
import { NotificationService, notificationView } from "../services/notification.service";

function single(request: Request, name: string) {
  const values = request.rawHeaders.filter((_, index) => index % 2 === 0).filter((key) => key.toLowerCase() === name);
  if (values.length === 0 && name === "cookie") throw new HttpError(401, "SESSION_INVALID", "Vui lòng đăng nhập lại");
  if (values.length === 0 && ["origin", "x-csrf-token"].includes(name)) throw new HttpError(403, name === "origin" ? "ORIGIN_INVALID" : "CSRF_INVALID", "Thiếu Origin hoặc CSRF token");
  if (values.length !== 1) throw new HttpError(400, "VALIDATION_FAILED", "Header thiếu hoặc trùng");
  return request.get(name)!;
}

function proof(request: Request, service: NotificationService, write: boolean) {
  if (!service.config.enabled) throw new HttpError(403, "FEATURE_DISABLED", "Thông báo chưa được bật");
  const cookies = single(request, "cookie").split(";").map((value) => value.trim()).filter((value) => value.startsWith("tokenAdmin="));
  if (cookies.length !== 1 || !/^tokenAdmin=[A-Za-z0-9._~-]{1,4096}$/.test(cookies[0])) throw new HttpError(401, "SESSION_INVALID", "Vui lòng đăng nhập lại");
  let csrf: string | undefined;
  if (write) {
    if (!service.config.allowedOrigins.includes(single(request, "origin"))) throw new HttpError(403, "ORIGIN_INVALID", "Origin không được phép");
    csrf = single(request, "x-csrf-token");
    if (!/^[A-Za-z0-9_-]{1,256}$/.test(csrf)) throw new HttpError(403, "CSRF_INVALID", "CSRF token không hợp lệ");
  }
  return { cookie: cookies[0], csrf };
}

/** Registers owner-scoped inbox and idempotent read-state mutations. */
export function notificationRouter(service: NotificationService) {
  const router = Router();
  router.use((_request, response, next) => { response.setHeader("Cache-Control", "no-store"); next(); });
  router.get("/api/v1/notifications", async (request, response) => {
    const { cookie } = proof(request, service, false);
    if (Object.keys(request.query).some((key) => !["limit", "cursor", "unreadOnly"].includes(key)) ||
      Object.values(request.query).some((value) => typeof value !== "string")) throw new HttpError(400, "VALIDATION_FAILED", "Query không hợp lệ");
    const limit = request.query.limit === undefined ? 20 : Number(request.query.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 50 || (request.query.unreadOnly !== undefined && !["true", "false"].includes(request.query.unreadOnly as string))) throw new HttpError(400, "VALIDATION_FAILED", "Query không hợp lệ");
    const actor = await service.context(cookie);
    const page = await service.repository.list(actor.userId, request.query.unreadOnly === "true", limit, request.query.cursor as string | undefined, service.config.documentDeletedEnabled);
    const allowed = await service.authorize(actor.userId, cookie, page.rows);
    response.json(success({ items: page.rows.filter((row) => allowed.includes(row._id as any)).map(notificationView), nextCursor: page.nextCursor }));
  });
  router.get("/api/v1/notifications/:notificationId", async (request, response) => {
    const { cookie } = proof(request, service, false);
    if (Object.keys(request.query).length || !/^[a-f0-9]{64}$/.test(String(request.params.notificationId))) throw new HttpError(400, "VALIDATION_FAILED", "ID không hợp lệ");
    const actor = await service.context(cookie);
    const row = await service.repository.get(String(request.params.notificationId), actor.userId);
    if (!(await service.authorize(actor.userId, cookie, [row])).includes(row._id as any)) throw new HttpError(404, "RESOURCE_NOT_FOUND", "Không tìm thấy thông báo");
    response.json(success(notificationView(row)));
  });
  router.patch("/api/v1/notifications/:notificationId", async (request, response) => {
    const { cookie, csrf } = proof(request, service, true);
    if (Object.keys(request.query).length || !/^[a-f0-9]{64}$/.test(String(request.params.notificationId))) throw new HttpError(400, "VALIDATION_FAILED", "ID không hợp lệ");
    exactFields(request.body, ["read"]);
    if (typeof request.body.read !== "boolean") throw new HttpError(400, "VALIDATION_FAILED", "read phải là boolean");
    const actor = await service.context(cookie, csrf);
    const row = await service.repository.get(String(request.params.notificationId), actor.userId);
    if (!(await service.authorize(actor.userId, cookie, [row], csrf)).includes(row._id as any)) throw new HttpError(404, "RESOURCE_NOT_FOUND", "Không tìm thấy thông báo");
    const updated = await service.repository.mark(String(request.params.notificationId), actor.userId, request.body.read);
    if (!(await service.authorize(actor.userId, cookie, [updated], csrf)).includes(row._id as any)) throw new HttpError(404, "RESOURCE_NOT_FOUND", "Không tìm thấy thông báo");
    response.json(success(notificationView(updated)));
  });
  return router;
}

/** Sanitized Notification boundary; Mongo failures never reveal connection details. */
export const notificationError: ErrorRequestHandler = (error, _request, response, _next) => {
  const status = error instanceof HttpError ? error.status : error.type === "entity.parse.failed" ? 400 : error.type === "entity.too.large" ? 413 : 503;
  response.status(status).json(failure({ errorCode: error instanceof HttpError ? error.errorCode : status === 400 ? "VALIDATION_FAILED" : status === 413 ? "PAYLOAD_TOO_LARGE" : "STORAGE_UNAVAILABLE", errorMessage: error instanceof HttpError ? error.message : "Không thể xử lý thông báo", fieldErrors: {} }));
};
