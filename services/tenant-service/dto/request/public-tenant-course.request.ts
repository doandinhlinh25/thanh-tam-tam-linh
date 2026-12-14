import Joi from "joi";
import { PUBLIC_READ, PublicReadOperation } from "../../configs/public-tenant-course.config";
import { PublicReadError } from "../../exceptions/public-tenant-course.exception";

/** Validated selector/query; identity is supplied separately by Auth. */
export interface PublicReadRequest {
  operation: PublicReadOperation;
  tenantId?: string;
  courseId?: string;
  page: number;
  limit: number;
  search?: string;
  status?: "active" | "draft" | "archived";
}
const id = Joi.string().pattern(/^[a-fA-F0-9]{24}$/).lowercase();
const page = Joi.string().pattern(/^[0-9]+$/).custom((value, helpers) =>
  Number.isSafeInteger(Number(value)) && Number(value) >= 1 && Number(value) <= PUBLIC_READ.maxPage
    ? Number(value) : helpers.error("any.invalid"));
const limit = Joi.string().pattern(/^[0-9]+$/).custom((value, helpers) =>
  Number.isSafeInteger(Number(value)) && Number(value) >= 1 && Number(value) <= PUBLIC_READ.maxLimit
    ? Number(value) : helpers.error("any.invalid"));

/**
 * Parses raw query/path scalars without Express query coercion or header fallbacks.
 * @param operation Matched read operation. @param rawUrl Original request target.
 * @param segments Raw matched ID segments. @returns Validated read request.
 * @throws PublicReadError for invalid, duplicate or unsupported input.
 */
export function parsePublicReadRequest(operation: PublicReadOperation, rawUrl: string, segments: string[]): PublicReadRequest {
  const rawQuery = rawUrl.includes("?") ? rawUrl.slice(rawUrl.indexOf("?") + 1) : "";
  const query = new URLSearchParams(rawQuery);
  const list = operation.endsWith("List");
  const fields: Record<string, Joi.Schema> = list ? { page, limit } : {};
  if (operation === "courseList") {
    fields.search = Joi.string().trim().max(PUBLIC_READ.maxSearch).allow("");
    fields.status = Joi.string().valid(...PUBLIC_READ.statuses);
  }
  const values: Record<string, string> = Object.create(null);
  for (const [key, value] of query) {
    if (!Object.hasOwn(fields, key) || Object.hasOwn(values, key))
      throw new PublicReadError("VALIDATION_FAILED", { query: "Tham số không được hỗ trợ hoặc bị lặp." });
    values[key] = value;
  }
  const decoded: string[] = [];
  try { for (const segment of segments) decoded.push(decodeURIComponent(segment)); }
  catch { throw new PublicReadError("VALIDATION_FAILED", { path: "ID không hợp lệ." }); }
  const selectorSchema = Joi.object({ tenantId: id, courseId: id });
  const selectors = selectorSchema.validate({ ...(decoded[0] !== undefined ? { tenantId: decoded[0] } : {}),
    ...(decoded[1] !== undefined ? { courseId: decoded[1] } : {}) });
  if (selectors.error) throw new PublicReadError("VALIDATION_FAILED", { path: "ID không hợp lệ." });
  const result = Joi.object(fields).unknown(false).validate(values, { abortEarly: false });
  if (result.error) throw new PublicReadError("VALIDATION_FAILED", Object.fromEntries(
    result.error.details.map((detail) => [String(detail.path[0]), "Giá trị không hợp lệ."])));
  return { operation, ...selectors.value, page: PUBLIC_READ.defaultPage, limit: PUBLIC_READ.defaultLimit, ...result.value };
}
