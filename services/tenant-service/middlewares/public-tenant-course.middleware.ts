import { ErrorRequestHandler, RequestHandler } from "express";
import cors from "cors";
import { failure } from "@saas/common";
import { PUBLIC_ERRORS, PUBLIC_READ } from "../configs/public-tenant-course.config";
import { publicReadFailure } from "../helpers/public-tenant-course.helper";

/** @param origins Configured browser origins. @returns One isolated CORS/header chain. */
export function publicReadHeaders(origins: string[]): RequestHandler[] {
  return [(req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    // These uncached reads always send their verified status/envelope, never an implicit 304.
    if (req.method === "GET" || req.method === "HEAD") {
      delete req.headers["if-none-match"];
      delete req.headers["if-modified-since"];
    }
    next();
  }, cors({ origin: (origin, callback) => callback(null, origin && origins.includes(origin) ? origin : false),
    credentials: true, methods: [...PUBLIC_READ.methods], allowedHeaders: ["Content-Type", "X-CSRF-Token"] })];
}
/** Serialize errors only inside the matched public operation. */
export const publicReadErrorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  const safe = publicReadFailure(error);
  if (res.destroyed || res.headersSent) return;
  res.status(PUBLIC_ERRORS[safe.code].status).json(failure({
    errorCode: safe.code, errorMessage: safe.message, fieldErrors: safe.fieldErrors
  }));
};
