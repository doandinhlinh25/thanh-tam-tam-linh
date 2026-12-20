import type { ActivityEvent, ActivityListResponse } from "../features/activityAudit/api/activityAuditApi.types";
import { courseId, tenantId } from "./workspaceFixtures";

export const actorId = "bbbbbbbbbbbbbbbbbbbbbbbb";
export const targetId = "eeeeeeeeeeeeeeeeeeeeeeee";
export const eventIdV2 = "dddddddddddddddddddddddd";
export const eventIdV1 = "ffffffffffffffffffffffff";

export const activityEventV2: ActivityEvent = {
  id: eventIdV2,
  tenantId,
  userId: actorId,
  action: "course:update",
  version: 2,
  source: "tenant",
  outcome: "committed",
  courseId,
  resourceType: "course",
  resourceId: courseId,
  targetUserId: targetId,
  createdAt: "2026-12-15T07:30:00.000Z",
};

export const activityEventLegacyV1: ActivityEvent = {
  id: eventIdV1,
  tenantId,
  userId: actorId,
  action: "tenant_write",
  version: 1,
  source: "tenant",
  outcome: "committed",
  courseId: null,
  resourceType: null,
  resourceId: null,
  targetUserId: null,
  createdAt: "2026-12-10T04:00:00.000Z",
};

export function activityList(overrides: Partial<ActivityListResponse> = {}): ActivityListResponse {
  return {
    items: [activityEventV2, activityEventLegacyV1],
    total: 2,
    page: 1,
    pageSize: 20,
    totalPages: 1,
    window: {
      from: "2026-11-20T00:00:00.000Z",
      to: "2026-12-20T00:00:00.000Z",
    },
    coverage: {
      sources: ["tenant"],
      includesFailedAttempts: false,
      legacyCourseAttribution: "unavailable",
    },
    ...overrides,
  };
}

export const reportingSuccess = <T>(data: T) => ({ code: "success", data });
export const reportingError = (reasonCode: string, message = "Request failed") => ({
  code: "error",
  message,
  reasonCode,
});
