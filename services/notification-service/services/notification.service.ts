import { HttpError } from "@saas/http";
import { NotificationRepository, NotificationRow } from "../repositories/notification.repository";
import { eventRequest, objectId } from "../dto/request/notification.request";
import { servicePost } from "../helpers/notification-http.helper";

/** Runtime configuration, owned by Notification; tokens never enter inbox records. */
export interface NotificationConfig {
  tenantUrl: string; tenantToken: string; documentUrl: string; documentToken: string;
  enabled: boolean; workerEnabled: boolean; documentDeletedEnabled: boolean; allowedOrigins: string[];
}
const messages: Record<NotificationRow["kind"], string> = {
  "document.completed": "Tài liệu đã xử lý xong",
  "document.failed": "Xử lý tài liệu thất bại",
  "document.deleted": "Tài liệu đã được xóa",
  "tenant.invitation": "Bạn có lời mời tham gia tenant"
};

/** Safe public projection; never exposes source dispatch state or invite tokens. */
export function notificationView(row: NotificationRow) {
  return { id: row._id, type: row.kind, message: messages[row.kind], tenantId: row.tenantId, courseId: row.courseId,
    resourceId: row.resourceId, occurredAt: row.occurredAt, createdAt: row.createdAt, read: row.readAt !== null, readAt: row.readAt };
}

/** Inbox authority uses Tenant's existing Auth/session/course policy. */
export class NotificationService {
  constructor(readonly repository: NotificationRepository, readonly config: NotificationConfig) {}

  async context(cookie: string, csrf?: string, rows: NotificationRow[] = []) {
    const data = await servicePost(new URL("/internal/notifications/context", this.config.tenantUrl).href,
      this.config.tenantToken, { resources: rows.map((row) => ({ id: row._id, kind: row.kind, tenantId: row.tenantId, courseId: row.courseId, resourceId: row.resourceId })) },
      { Cookie: cookie, ...(csrf ? { "X-CSRF-Token": csrf } : {}) });
    if (typeof data.userId !== "string" || !objectId.test(data.userId) || typeof data.csrfVerified !== "boolean" || !Array.isArray(data.allowedIds) || data.allowedIds.length > rows.length ||
      data.allowedIds.some((id: unknown) => typeof id !== "string" || !rows.some((row) => row._id === id)) || (csrf && data.csrfVerified !== true))
      throw new HttpError(502, "DEPENDENCY_RESPONSE_INVALID", "Context không hợp lệ");
    return data as { userId: string; allowedIds: string[]; csrfVerified: boolean };
  }

  async authorize(owner: string, cookie: string, rows: NotificationRow[], csrf?: string) {
    const visible = rows.filter((row) => row.kind !== "document.deleted" || this.config.documentDeletedEnabled);
    const current = await this.context(cookie, csrf, visible);
    if (current.userId !== owner) throw new HttpError(401, "SESSION_INVALID", "Phiên đăng nhập đã thay đổi");
    return current.allowedIds.filter((id) => rows.some((row) => row._id === id &&
      (row.kind !== "document.deleted" || this.config.documentDeletedEnabled)));
  }

  /** Delivery is at-least-once; source ack follows majority-confirmed inbox insertion. */
  async drain(source: "tenant" | "document") {
    const url = source === "tenant" ? this.config.tenantUrl : this.config.documentUrl;
    const token = source === "tenant" ? this.config.tenantToken : this.config.documentToken;
    const data = await servicePost(new URL("/internal/notifications/pending", url).href, token, {});
    if (!Array.isArray(data.items) || data.items.length > 10) throw new HttpError(502, "SOURCE_RESPONSE_INVALID", "Batch không hợp lệ");
    for (const item of data.items) {
      const event = eventRequest(item, source);
      await this.repository.insert(source, event);
      await servicePost(new URL("/internal/notifications/ack", url).href, token, { id: event.id });
    }
  }
}
