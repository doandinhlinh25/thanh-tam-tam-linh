export const activityActions = [
  "tenant:quota:update",
  "tenant_write", "tenant:create", "tenant:update", "tenant:status", "tenant:delete", "tenant:settings:update", "course:create", "course:update", "course:delete",
  "course:lecturer:assign", "course:lecturer:remove", "course:student:enroll", "course:student:unenroll",
  "member:add", "member:role:update", "member:revoke", "invitation:create", "invitation:resend:requested", "invitation:revoke", "invitation:accept"
] as const;
export type ActivityAction = typeof activityActions[number];
export interface ActivityContext {
  action: ActivityAction;
  courseId?: string;
  resourceType?: "tenant" | "course" | "member" | "invitation";
  resourceId?: string;
  targetUserId?: string;
}
export const activityLimits = { pageSize: 100, exportRows: 5000, exportBytes: 4 * 1024 * 1024, queryMs: 2500, windowDays: 366 };
