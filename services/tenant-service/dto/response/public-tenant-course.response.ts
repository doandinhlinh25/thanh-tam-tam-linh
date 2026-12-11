import { formatInstant } from "@saas/common";
import { PUBLIC_READ } from "../../configs/public-tenant-course.config";

/** Public tenant metadata, with the current actor's role only. */
export interface TenantSummary {
  id: string; code: string; name: string; description: string; status: "active";
  role: typeof PUBLIC_READ.roles[number]; createdAt: string; updatedAt: string;
}
/** Public course metadata. Reading it does not grant content actions. */
export interface CourseSummary {
  id: string; tenantId: string; code: string; name: string; description: string;
  status: typeof PUBLIC_READ.statuses[number]; createdAt: string; updatedAt: string;
}
/** Page-local metadata; not a snapshot across requests. */
export interface ReadPagination { page: number; limit: number; total: number; totalPages: number }
/** The four public payload variants; envelope is supplied by @saas/common. */
export type PublicReadResult = { tenants: TenantSummary[]; pagination: ReadPagination } |
  { tenant: TenantSummary } | { courses: CourseSummary[]; pagination: ReadPagination } | { course: CourseSummary };

function objectId(value: unknown): string {
  const text = String(value);
  if (!/^[a-f0-9]{24}$/.test(text)) throw new Error("Invalid stored identifier");
  return text;
}
function text(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) throw new Error("Invalid stored metadata");
  return value;
}
function instant(value: unknown): string {
  if (!(value instanceof Date) || !Number.isFinite(value.getTime())) throw new Error("Invalid stored timestamp");
  return formatInstant(value);
}
function metadata(row: Record<string, unknown>) {
  if (row.description !== undefined && typeof row.description !== "string") throw new Error("Invalid stored description");
  return { id: objectId(row._id), code: text(row.code), name: text(row.name), description: row.description ?? "",
    createdAt: instant(row.createdAt), updatedAt: instant(row.updatedAt) } as {
      id: string; code: string; name: string; description: string; createdAt: string; updatedAt: string };
}

/** @param row Tenant projection. @returns Public allowlisted metadata. @throws Error on corrupt stored data. */
export function tenantSummary(row: Record<string, unknown>): TenantSummary {
  if (row.status !== "active" || !PUBLIC_READ.roles.includes(row.role as TenantSummary["role"])) throw new Error("Invalid tenant scope");
  return { ...metadata(row), status: "active", role: row.role as TenantSummary["role"] };
}
/** @param row Course projection. @returns Public allowlisted metadata. @throws Error on corrupt stored data. */
export function courseSummary(row: Record<string, unknown>): CourseSummary {
  if (!PUBLIC_READ.statuses.includes(row.status as CourseSummary["status"])) throw new Error("Invalid stored status");
  return { ...metadata(row), tenantId: objectId(row.tenantId), status: row.status as CourseSummary["status"] };
}
