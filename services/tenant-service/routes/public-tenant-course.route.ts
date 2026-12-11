import { Router, RequestHandler } from "express";
import { PUBLIC_READ, PublicReadOperation } from "../configs/public-tenant-course.config";
import { PublicReadError } from "../exceptions/public-tenant-course.exception";
import { publicReadHeaders, publicReadErrorHandler } from "../middlewares/public-tenant-course.middleware";

const shapes: [RegExp, PublicReadOperation][] = [
  [/^\/api\/v1\/tenants$/, "tenantList"],
  [/^\/api\/v1\/tenants\/([^/]+)$/, "tenantDetail"],
  [/^\/api\/v1\/tenants\/([^/]+)\/courses$/, "courseList"],
  [/^\/api\/v1\/tenants\/([^/]+)\/courses\/([^/]+)$/, "courseDetail"]
];

/**
 * Matches only the four read shapes, preserving dashboard/admin/internal routing.
 * @param handler Public read controller. @param origins Allowed CORS origins.
 * @returns Strict isolated router with its own error boundary.
 */
export function createPublicTenantCourseRouter(handler: RequestHandler, origins: string[]): Router {
  const router = Router({ strict: true, caseSensitive: true });
  const operation = Router({ strict: true, caseSensitive: true });
  operation.use(...publicReadHeaders(origins));
  operation.use((req, res, next) => {
    // cors() falls through for a disallowed origin; preflight must still never read identity/data.
    if (req.method === "OPTIONS") { res.status(204).end(); return; }
    if (!PUBLIC_READ.methods.includes(req.method as "GET")) {
      res.setHeader("Allow", PUBLIC_READ.allow);
      next(new PublicReadError("METHOD_NOT_ALLOWED"));
      return;
    }
    next();
  });
  operation.use(handler);
  operation.use(publicReadErrorHandler);
  router.use((req, res, next) => {
    const match = shapes.map(([pattern, name]) => ({ match: pattern.exec(req.path), name })).find((value) => value.match);
    if (!match) { next(); return; }
    res.locals.publicReadOperation = match.name;
    res.locals.publicReadSegments = match.match!.slice(1);
    operation(req, res, next);
  });
  return router;
}
