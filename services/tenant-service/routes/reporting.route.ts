import { Router } from "express";
import Joi from "joi";
import Membership from "../models/tenant-membership.model";
import { ReportingAuthorizationService } from "../services/reporting-authorization.service";
import { reportingPost } from "../helpers/reporting-http.helper";
import { AuthClient } from "../helpers/auth.helper";
import { compareSecret, hashToken } from "../helpers/token.helper";
import { ServiceError, errorResponse } from "../helpers/error.helper";

const router = Router();
const id = Joi.string().hex().length(24).lowercase().required();
const schema = Joi.object({ tenantId: id, courseId: id.optional(),
  action: Joi.string().valid("dashboard:read", "feedback:read", "document:read", "document:upload", "document:delete", "evaluation:read", "evaluation:write", "usage:read").required() }).required();

router.post("/internal/reporting/authorize", async (req, res) => {
  try {
    const callers = ["CHAT_SERVICE_TOKEN", "DOCUMENT_SERVICE_TOKEN"].filter((name) => {
      const key = process.env[name];
      return key && key.length >= 32 && compareSecret(req.get("authorization") || "", "Bearer " + key);
    });
    if (callers.length !== 1) throw new ServiceError("Service chưa xác thực!", 401, "SERVICE_CREDENTIAL_INVALID");
    const { value, error } = schema.validate(req.body);
    if (error) throw new ServiceError("Scope không hợp lệ!", 400, "VALIDATION_FAILED");
    if ((callers[0] === "CHAT_SERVICE_TOKEN" && !["feedback:read", "evaluation:read", "evaluation:write", "usage:read"].includes(value.action)) ||
      (callers[0] === "DOCUMENT_SERVICE_TOKEN" && !["document:read", "document:upload", "document:delete"].includes(value.action)))
      throw new ServiceError("Caller không có quyền này!", 403, "ACCESS_DENIED");
    const reference = req.get("x-actor-delegation");
    let actorId: string;
    if (reference) {
      if (["document:upload", "document:delete", "evaluation:write"].includes(value.action) || !/^ad1_[A-Za-z0-9_-]{43}$/.test(reference))
        throw new ServiceError("Actor không đúng purpose!", 403, "ACCESS_DENIED");
      const actor = await reportingPost(process.env.AUTH_SERVICE_URL, "/internal/management-actors/introspect",
        process.env.AUTH_TENANT_TOKEN, { tenantId: value.tenantId, actorDelegation: reference });
      if (!/^[a-f0-9]{24}$/.test(actor.actorId) || actor.tenantId !== value.tenantId || actor.purpose !== "reporting:read")
        throw new ServiceError("Actor không hợp lệ!", 503, "DEPENDENCY_UNAVAILABLE");
      actorId = actor.actorId;
    } else {
      const actor = await AuthClient.getIdentity(req.get("cookie") || "");
      actorId = actor.id;
      if (["document:upload", "document:delete", "evaluation:write"].includes(value.action)) {
        const allowed = (process.env.ALLOWED_ORIGINS || "").split(",").map((item) => item.trim()).filter(Boolean);
        if (!allowed.includes(req.get("origin") || "") || !req.get("x-csrf-token") ||
          !compareSecret(hashToken(req.get("x-csrf-token")!), actor.csrfHash))
          throw new ServiceError("Origin hoặc CSRF không hợp lệ!", 403, "CSRF_INVALID");
      }
    }
    res.json({ code: "success", data: await ReportingAuthorizationService.resolve(value.tenantId, actorId, value.action, value.courseId) });
  } catch (error) { errorResponse(res, error); }
});

router.get("/api/v1/tenants/:tenantId/dashboard", async (req, res) => {
  let reference: string | undefined;
  const deadline = Date.now() + 5000;
  const budget = () => {
    const remaining = deadline - Date.now();
    if (remaining < 1) throw new ServiceError("Quá thời gian tổng hợp báo cáo!", 504, "DEPENDENCY_TIMEOUT");
    return Math.min(3000, remaining);
  };
  try {
    if (process.env.DASHBOARD_ENABLED !== "true") throw new ServiceError("Dashboard đang đóng!", 403, "FEATURE_DISABLED");
    const { value, error } = Joi.object({ tenantId: id, courseId: id.optional(), from: Joi.date().iso(),
      to: Joi.date().iso(), recentLimit: Joi.number().integer().min(1).max(10).default(5) })
      .validate({ ...req.query, tenantId: req.params.tenantId });
    if (error || (value.from && value.to && value.from >= value.to)) throw new ServiceError("Query không hợp lệ!", 400, "VALIDATION_FAILED");
    const actor = await AuthClient.getIdentity(req.get("cookie") || "", budget());
    const scope = await ReportingAuthorizationService.resolve(value.tenantId, actor.id, "dashboard:read", value.courseId);
    const grant = await reportingPost(process.env.AUTH_SERVICE_URL, "/internal/management-actors/issue", process.env.AUTH_TENANT_TOKEN,
      { tenantId: value.tenantId }, { Cookie: req.get("cookie") || "" }, budget());
    if (!/^ad1_[A-Za-z0-9_-]{43}$/.test(grant.actorDelegation)) throw new ServiceError("Actor không hợp lệ!", 503);
    reference = grant.actorDelegation;
    const body = { tenantId: value.tenantId, courseId: value.courseId, from: value.from?.toISOString(), to: value.to?.toISOString(), recentLimit: value.recentLimit };
    const sections = await Promise.allSettled([
      reportingPost(process.env.DOCUMENT_SERVICE_URL, "/internal/reporting/summary", process.env.DOCUMENT_REPORTING_TOKEN, body, { "x-actor-delegation": reference! }, budget()),
      reportingPost(process.env.CHAT_SERVICE_URL, "/internal/reporting/summary", process.env.CHAT_REPORTING_TOKEN, body, { "x-actor-delegation": reference! }, budget())
    ]);
    await AuthClient.getIdentity(req.get("cookie") || "", budget());
    const latest = await ReportingAuthorizationService.resolve(value.tenantId, actor.id, "dashboard:read", value.courseId);
    if (latest.scopeFingerprint !== scope.scopeFingerprint) throw new ServiceError("Quyền đã thay đổi, vui lòng thử lại!", 403, "ACCESS_DENIED");
    const maxRecent = value.recentLimit;
    const section = (index: number) => {
      const result = sections[index];
      const natural = (input: unknown): input is number => typeof input === "number" && Number.isSafeInteger(input) && input >= 0;
      if (result.status === "fulfilled" && result.value.scopeFingerprint === scope.scopeFingerprint &&
          typeof result.value.asOf === "string" && !Number.isNaN(Date.parse(result.value.asOf)) && natural(result.value.total)) {
        const value = result.value;
        if (index === 0 && value.byStatus && ["pending", "processing", "completed", "failed"].every((key) => natural(value.byStatus[key])) &&
          ["pending", "processing", "completed", "failed"].reduce((sum, key) => sum + value.byStatus[key], 0) === value.total &&
          Array.isArray(value.recentDocuments) && value.recentDocuments.length <= maxRecent &&
          value.recentDocuments.every((item: unknown) => item && typeof item === "object" && !Array.isArray(item))) {
          // Explicit projection: downstream metadata must never leak object-store fields or credentials.
          const fields = ["id", "tenantId", "courseId", "fileName", "byteSize", "documentVersion", "pageCount", "chunkCount", "rawStatus", "uiStatus", "createdAt", "updatedAt", "finishedAt", "excerptAvailable"];
          const items = value.recentDocuments.map((item: Record<string, unknown>) => Object.fromEntries(fields.filter((field) => field in item).map((field) => [field, item[field]])));
          if (items.every((item: any) => item.tenantId === scope.tenantId && scope.courses.some((course) => course.id === item.courseId)))
            return { available: true, values: { total: value.total, byStatus: Object.fromEntries(["pending", "processing", "completed", "failed"].map((key) => [key, value.byStatus[key]])), recentDocuments: items }, asOf: value.asOf };
        }
        if (index === 1 && natural(value.positive) && natural(value.negative) && value.positive + value.negative === value.total)
          return { available: true, values: { total: value.total, positive: value.positive, negative: value.negative,
            positiveRate: value.total ? value.positive / value.total : null }, asOf: value.asOf };
      }
      return { available: false, values: null, reasonCode: "DEPENDENCY_UNAVAILABLE" };
    };
    const documents = section(0), feedback = section(1);
    budget();
    const members = ["tenant_owner", "tenant_admin"].includes(scope.role)
      ? await Membership.countDocuments({ tenantId: value.tenantId, status: "active", deleted: false }).maxTimeMS(budget()) : null;
    budget();
    res.json({ code: "success", data: { tenantId: value.tenantId, asOf: new Date().toISOString(),
      courses: scope.courses.length, members, documents, feedback,
      evaluation: { available: false, values: null }, partial: !documents.available || !feedback.available } });
  } catch (error) { errorResponse(res, error); }
  finally {
    if (reference) await reportingPost(process.env.AUTH_SERVICE_URL, "/internal/management-actors/revoke", process.env.AUTH_TENANT_TOKEN,
      { actorDelegation: reference }).catch(() => undefined); // bounded TTL still applies on cleanup outage
  }
});
export default router;
