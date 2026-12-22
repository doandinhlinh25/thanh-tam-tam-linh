import { HttpError } from "@saas/http";

const COURSE_DELETED = "document.deleted";
const DOCUMENT_EVENTS = ["document.completed", "document.failed", COURSE_DELETED] as const;

/** Trusted source event. Never includes browser credentials or document content. */
export interface NotificationEvent {
  id: string;
  kind: typeof DOCUMENT_EVENTS[number] | "tenant.invitation";
  recipientUserId: string;
  tenantId: string;
  resourceId: string;
  courseId: string | null;
  occurredAt: string;
}
export const objectId = /^[a-f0-9]{24}$/;
export const resourceId = /^[A-Za-z0-9_:-]{1,128}$/;
const eventKeys = ["id", "kind", "recipientUserId", "tenantId", "resourceId", "courseId", "occurredAt"];

/** Validates an event at the service boundary; source is selected by configuration. */
export function eventRequest(input: unknown, source: "tenant" | "document"): NotificationEvent {
  const value = input as NotificationEvent;
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some((key) => !eventKeys.includes(key)) ||
      typeof value.id !== "string" || !resourceId.test(value.id) || typeof value.recipientUserId !== "string" || !objectId.test(value.recipientUserId) || typeof value.tenantId !== "string" || !objectId.test(value.tenantId) ||
      typeof value.resourceId !== "string" || !resourceId.test(value.resourceId) || !(value.courseId === null || (typeof value.courseId === "string" && objectId.test(value.courseId))) ||
      typeof value.occurredAt !== "string" || !/^\d{4}-\d\d-\d\dT.*Z$/.test(value.occurredAt) || !Number.isFinite(Date.parse(value.occurredAt)) ||
      (value.kind === COURSE_DELETED && value.courseId === null) ||
      !(source === "tenant" ? value.kind === "tenant.invitation" : DOCUMENT_EVENTS.some((kind) => kind === value.kind))) {
    throw new HttpError(502, "SOURCE_RESPONSE_INVALID", "Sự kiện thông báo không hợp lệ");
  }
  if (new Date(value.occurredAt).toISOString().slice(0, 10) !== value.occurredAt.slice(0, 10)) throw new HttpError(502, "SOURCE_RESPONSE_INVALID", "Ngày sự kiện không hợp lệ");
  return value;
}

/** Rejects unrecognized fields rather than silently accepting identity/scope inputs. */
export function exactFields(value: unknown, fields: string[]): asserts value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some((key) => !fields.includes(key)))
    throw new HttpError(400, "VALIDATION_FAILED", "Request không hợp lệ");
}
