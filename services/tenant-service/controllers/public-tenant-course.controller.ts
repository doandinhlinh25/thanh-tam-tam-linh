import { RequestHandler } from "express";
import { success } from "@saas/common";
import { PublicTenantCourseService } from "../services/public-tenant-course.service";
import { parsePublicReadRequest } from "../dto/request/public-tenant-course.request";
import { PublicReadBudget } from "../helpers/public-tenant-course.helper";
import { PublicReadError } from "../exceptions/public-tenant-course.exception";

/** @param service Public use-case owner. @returns A read-only HTTP adapter with disconnect cleanup. */
export function publicTenantCourseController(service = new PublicTenantCourseService()): RequestHandler {
  return async (req, res, next) => {
    const budget = new PublicReadBudget();
    const cancel = () => { if (!res.writableEnded) budget.cancel(); };
    res.once("close", cancel);
    try {
      const data = await service.read(req.get("cookie") || "", budget, () => {
        if (req.get("transfer-encoding") || (req.get("content-length") && req.get("content-length") !== "0"))
          throw new PublicReadError("VALIDATION_FAILED", { body: "API đọc không nhận request body." });
        return parsePublicReadRequest(res.locals.publicReadOperation, req.originalUrl, res.locals.publicReadSegments);
      });
      budget.remaining();
      if (!res.destroyed) res.json(success(data));
    } catch (error) { next(error); }
    finally { res.off("close", cancel); budget.close(); }
  };
}
