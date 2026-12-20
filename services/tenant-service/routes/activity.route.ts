import { Router, Request, Response } from "express";
import cors from "cors";
import { AuthClient } from "../helpers/auth.helper";
import { errorResponse, ServiceError } from "../helpers/error.helper";
import { ActivityService } from "../services/activity.service";
import { activityId, parseActivityQuery } from "../dto/request/activity.request";

const paths = ["/api/v1/tenants/:tenantId/activity", "/api/v1/tenants/:tenantId/activity/export", "/api/v1/tenants/:tenantId/activity/:eventId"];
async function read(req: Request, res: Response, operation: "list" | "detail" | "export") {
  res.set({ "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  try {
    if (process.env.ACTIVITY_AUDIT_ENABLED !== "true") throw new ServiceError("Tra cứu nhật ký chưa bật!", 403, "FEATURE_DISABLED");
    const tenantId = activityId(String(req.params.tenantId));
    const selectors = req.rawHeaders.filter((_, index) => index % 2 === 0 && req.rawHeaders[index].toLowerCase() === "x-tenant-id");
    if (selectors.length !== 1 || req.get("x-tenant-id") !== tenantId || req.get("transfer-encoding") || (req.get("content-length") && req.get("content-length") !== "0"))
      throw new ServiceError("Selected tenant hoặc request body không hợp lệ!", 400, "VALIDATION_FAILED");
    const cookie = req.get("cookie") || "";
    if (cookie.split(";").filter(value => value.trim().startsWith("tokenAdmin=")).length !== 1)
      throw new ServiceError("Phiên đăng nhập không hợp lệ!", 401, "SESSION_INVALID");
    const query = parseActivityQuery(req.originalUrl, operation === "export");
    if (operation === "detail" && new URL(req.originalUrl, "http://activity.local").search) throw new ServiceError("Chi tiết không nhận bộ lọc!", 400, "VALIDATION_FAILED");
    const actor = await AuthClient.getIdentity(cookie, 3000);
    const role = await ActivityService.scope(tenantId, actor.id);
    const result = operation === "list" ? await ActivityService.list(tenantId, query)
      : operation === "detail" ? await ActivityService.detail(tenantId, activityId(String(req.params.eventId)))
      : await ActivityService.export(tenantId, query);
    const current = await AuthClient.getIdentity(cookie, 3000);
    if (current.id !== actor.id || role !== await ActivityService.scope(tenantId, current.id))
      throw new ServiceError("Quyền truy cập đã thay đổi!", 403, "ACCESS_DENIED");
    if (operation === "export") {
      res.set({ "Content-Disposition": `attachment; filename="activity-${tenantId}.${query.format}"`,
        "Content-Type": query.format === "csv" ? "text/csv; charset=utf-8" : "application/json; charset=utf-8" });
      res.send(result);
    } else res.json({ code: "success", data: result });
  } catch (error) {
    const code = (error as { code?: number }).code;
    errorResponse(res, error instanceof ServiceError ? error : new ServiceError("Nhật ký tạm thời chưa khả dụng!", 503, code === 50 ? "DEPENDENCY_TIMEOUT" : "DEPENDENCY_UNAVAILABLE"));
  }
}
/** Construct after dotenv config, matching the isolated public-read router boundary. */
export function createActivityRouter(origins: string[]) {
  const router = Router({ strict: true, caseSensitive: true });
  const browser = cors({ origin: origins, credentials: true, methods: ["GET", "OPTIONS"],
    allowedHeaders: ["X-Tenant-Id", "Content-Type"], exposedHeaders: ["Content-Disposition"] });
  router.options(paths, browser);
  router.get(paths[0], browser, (req, res) => read(req, res, "list"));
  router.get(paths[1], browser, (req, res) => read(req, res, "export"));
  router.get(paths[2], browser, (req, res) => read(req, res, "detail"));
  return router;
}
