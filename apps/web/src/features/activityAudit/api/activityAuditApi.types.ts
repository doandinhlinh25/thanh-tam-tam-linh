export const ACTIVITY_ACTIONS = [
  "tenant_write",
  "tenant:create",
  "tenant:update",
  "tenant:status",
  "tenant:delete",
  "tenant:settings:update",
  "tenant:quota:update",
  "course:create",
  "course:update",
  "course:delete",
  "course:lecturer:assign",
  "course:lecturer:remove",
  "course:student:enroll",
  "course:student:unenroll",
  "member:add",
  "member:role:update",
  "member:revoke",
  "invitation:create",
  "invitation:resend:requested",
  "invitation:revoke",
  "invitation:accept",
] as const;

export type ActivityAction = (typeof ACTIVITY_ACTIONS)[number];
export type ActivityResourceType = "tenant" | "course" | "member" | "invitation";
export type ActivityExportFormat = "csv" | "json";

export interface ActivityWindow {
  from: string;
  to: string;
}

export interface ActivityCoverage {
  sources: readonly ["tenant"];
  includesFailedAttempts: false;
  legacyCourseAttribution: "unavailable";
}

export interface ActivityEvent {
  id: string;
  tenantId: string;
  userId: string;
  action: string;
  version: 1 | 2;
  source: "tenant";
  outcome: "committed";
  courseId: string | null;
  resourceType: ActivityResourceType | null;
  resourceId: string | null;
  targetUserId: string | null;
  createdAt: string;
}

export interface ActivityListResponse {
  items: ActivityEvent[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  window: ActivityWindow;
  coverage: ActivityCoverage;
}

export interface ActivityFilterParams {
  q?: string;
  userId?: string;
  targetUserId?: string;
  courseId?: string;
  action?: ActivityAction;
  from?: string;
  to?: string;
}

export interface ActivityListQuery extends ActivityFilterParams {
  page: number;
  pageSize: number;
}

export interface ActivityExportQuery extends ActivityFilterParams {
  format: ActivityExportFormat;
}

export interface ActivityExportFile {
  blob: Blob;
  filename: string;
  contentType: string;
}
