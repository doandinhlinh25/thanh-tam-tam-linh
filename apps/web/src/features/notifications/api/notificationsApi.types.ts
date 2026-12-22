import { ApiError, type ApiErrorKind } from "../../../shared/api/apiError";

export type NotificationType =
  | "document.completed"
  | "document.failed"
  | "document.deleted"
  | "tenant.invitation";

export interface NotificationItem {
  id: string;
  type: NotificationType;
  message: string;
  tenantId: string;
  courseId: string | null;
  resourceId: string;
  occurredAt: string;
  createdAt: string;
  read: boolean;
  readAt: string | null;
}

export interface NotificationsPageData {
  items: NotificationItem[];
  nextCursor: string | null;
}

export interface NotificationsListParams {
  limit?: number;
  unreadOnly?: boolean;
  cursor?: string;
  signal?: AbortSignal;
}

export class NotificationError extends ApiError {
  constructor(
    message: string,
    kind: ApiErrorKind,
    status?: number,
    errorCode?: string,
    fieldErrors: Record<string, string> = {},
  ) {
    super(message, kind, status, errorCode, fieldErrors);
    this.name = "NotificationError";
  }
}

export type NotificationErrorCategory =
  | "feature-disabled"
  | "session-invalid"
  | "csrf-invalid"
  | "origin-invalid"
  | "not-found"
  | "retryable";

export interface DescribedNotificationError {
  category: NotificationErrorCategory;
  message: string;
  canRetry: boolean;
}
