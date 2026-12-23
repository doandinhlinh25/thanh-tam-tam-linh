import { ApiError } from "../../../shared/api/apiError";
import { sendHttp, type HttpOptions } from "../../../shared/api/httpTransport";
import { array, id, invalid, object, text } from "../../workspace/api/workspaceRequest";

/** Tenant management behind Kong (contracts/openapi/tenant-management.v1.yaml). Extra keys are ignored. */
export type TenantRole = "tenant_owner" | "tenant_admin" | "lecturer" | "student";
export type CourseStatus = "active" | "draft" | "archived";

/** Display fields Tenant adds from Auth; absent when Auth could not answer. */
export interface Account { fullName?: string; email?: string }
export interface Person { userId: string; account?: Account }
export interface Member extends Person { id: string; role: TenantRole; status: string }
export interface Invitation { id: string; email: string; role: TenantRole; status: string; expiresAt: string; acceptedBy?: string }
export interface Course { id: string; code: string; name: string; description: string; status: CourseStatus }
export interface CourseDetail extends Course { lecturers: Person[]; studentCount: number }
export interface Page<T> { items: T[]; page: number; totalPages: number; total: number }

/** Upper bound for "load everything": 100 per page, far above any tenant quota in use. */
const MAX_PAGES = 50;

export type TenantStatus = "active" | "inactive" | "suspended";
export interface PlatformTenant { id: string; name: string; code: string; status: TenantStatus; plan: string }
export interface TenantStats { members: number; byRole: Record<string, number>; memberQuotaLeft?: number; courses: number; courseQuotaLeft?: number; enrollments: number }
/** A member's view of their organisation; plan and quota are sent to owners and admins only. */
export interface TenantProfile { name: string; description: string; domain: string; plan?: string; maxUsers?: number; maxStorageMB?: number; maxCourses?: number }

const ROLES: readonly string[] = ["tenant_owner", "tenant_admin", "lecturer", "student"];
const BASE = "/api/v1/admin/tenant";

const role = (v: unknown): TenantRole => { if (typeof v !== "string" || !ROLES.includes(v)) throw invalid(); return v as TenantRole; };
const courseStatus = (v: unknown): CourseStatus => { if (v !== "active" && v !== "draft" && v !== "archived") throw invalid(); return v; };
const optionalText = (v: unknown) => (typeof v === "string" ? v : "");

const person = (raw: unknown): Person => {
  const row = object(raw);
  if (row.account === undefined || row.account === null) return { userId: id(row.userId) };
  const account = object(row.account);
  return { userId: id(row.userId), account: {
    ...(typeof account.fullName === "string" && account.fullName.trim() ? { fullName: account.fullName } : {}),
    ...(typeof account.email === "string" ? { email: account.email } : {}),
  } };
};
const member = (raw: unknown): Member => {
  const m = object(raw);
  return { ...person(raw), id: id(m._id), role: role(m.role), status: text(m.status) };
};
const invitation = (raw: unknown): Invitation => {
  const i = object(raw);
  return { id: id(i._id), email: text(i.email), role: role(i.role), status: text(i.status), expiresAt: text(i.expiresAt),
    ...(typeof i.acceptedBy === "string" ? { acceptedBy: i.acceptedBy } : {}) };
};
const course = (raw: unknown): Course => {
  const c = object(raw);
  return { id: id(c._id), code: text(c.code), name: text(c.name), description: optionalText(c.description), status: courseStatus(c.status) };
};
const tenantStatus = (v: unknown): TenantStatus => { if (v !== "active" && v !== "inactive" && v !== "suspended") throw invalid(); return v; };
const platformTenant = (raw: unknown): PlatformTenant => {
  const t = object(raw);
  return { id: id(t._id), name: text(t.name), code: text(t.code), status: tenantStatus(t.status), plan: optionalText(t.plan) };
};
const optionalCount = (v: unknown) => (typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : undefined);
const paged = <T>(v: Record<string, unknown>, items: T[]): Page<T> => {
  const p = v.pagination === undefined ? undefined : object(v.pagination);
  const number = (x: unknown, fallback: number) => (typeof x === "number" && Number.isSafeInteger(x) && x >= 0 ? x : fallback);
  return { items, page: number(p?.page, 1), totalPages: number(p?.totalPages, 1), total: number(p?.total, items.length) };
};

/** Errors keep the service's message: Tenant writes these for the person doing the action. */
export class ManagementError extends ApiError {
  constructor(kind: ApiError["kind"], status?: number, readonly serverMessage?: string, code?: string) {
    super("Yêu cầu không thành công.", kind, status, code);
  }
}

export function createManagementApi(options: HttpOptions = {}) {
  async function call(method: string, path: string, { csrf, body, signal }: { csrf?: string; body?: unknown; signal?: AbortSignal } = {}) {
    const headers: Record<string, string> = {};
    if (method !== "GET") {
      if (!csrf?.trim()) throw new ManagementError("api", 403, undefined, "CSRF_INVALID");
      headers["X-CSRF-Token"] = csrf;
    }
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const response = await sendHttp(path, { method, cache: "no-store", signal, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, options);
    let value: unknown;
    try { value = await response.json(); }
    catch { throw new ManagementError(response.ok ? "invalid-response" : "http", response.status); }
    const v = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
    if (!response.ok || v?.code === "error") {
      throw new ManagementError("api", response.status, typeof v?.message === "string" ? v.message.slice(0, 200) : undefined,
        typeof v?.reasonCode === "string" ? v.reasonCode : undefined);
    }
    if (v?.code !== "success") throw new ManagementError("invalid-response", response.status);
    return v;
  }
  const t = (tenantId: string) => `${BASE}/${id(tenantId)}`;
  const query = (values: Record<string, string | number | undefined>) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(values)) if (value !== undefined && value !== "") params.set(key, String(value));
    return params.size ? `?${params}` : "";
  };

  async function everyPage<T>(load: (page: number) => Promise<Page<T>>): Promise<T[]> {
    const first = await load(1);
    const items = [...first.items];
    for (let page = 2; page <= Math.min(first.totalPages, MAX_PAGES); page += 1) items.push(...(await load(page)).items);
    return items;
  }

  const api = {
    allMembers(tenantId: string, signal?: AbortSignal) {
      return everyPage(page => api.members(tenantId, { page, limit: 100 }, signal));
    },
    allInvitations(tenantId: string, signal?: AbortSignal) {
      return everyPage(page => api.invitations(tenantId, page, signal));
    },
    async members(tenantId: string, filter: { role?: TenantRole | ""; page?: number; limit?: number }, signal?: AbortSignal) {
      const v = await call("GET", `${t(tenantId)}/members/list${query({ role: filter.role, page: filter.page, limit: filter.limit })}`, { signal });
      // Revoked memberships stay in the list; only current members are shown.
      return paged(v, array(v.members, member));
    },
    async addMember(tenantId: string, userId: string, newRole: TenantRole, csrf: string) {
      await call("POST", `${t(tenantId)}/members/add`, { csrf, body: { userId: id(userId), role: newRole } });
    },
    async changeRole(tenantId: string, memberId: string, newRole: TenantRole, csrf: string) {
      await call("PATCH", `${t(tenantId)}/members/${id(memberId)}/role`, { csrf, body: { role: newRole } });
    },
    async revokeMember(tenantId: string, memberId: string, csrf: string) {
      await call("PATCH", `${t(tenantId)}/members/${id(memberId)}/revoke`, { csrf });
    },
    async invitations(tenantId: string, page = 1, signal?: AbortSignal) {
      const v = await call("GET", `${t(tenantId)}/invitations/list${query({ page, limit: 100 })}`, { signal });
      return paged(v, array(v.invitations, invitation));
    },
    async invite(tenantId: string, email: string, newRole: TenantRole, csrf: string) {
      await call("POST", `${t(tenantId)}/invitations/create`, { csrf, body: { email: email.trim().toLowerCase(), role: newRole } });
    },
    async resendInvitation(tenantId: string, invitationId: string, csrf: string) {
      await call("POST", `${t(tenantId)}/invitations/${id(invitationId)}/resend`, { csrf });
    },
    async revokeInvitation(tenantId: string, invitationId: string, csrf: string) {
      await call("PATCH", `${t(tenantId)}/invitations/${id(invitationId)}/revoke`, { csrf });
    },
    async acceptInvitation(token: string, csrf: string) {
      const v = await call("POST", `${BASE}/invitations/accept`, { csrf, body: { token } });
      return { tenantId: typeof v.tenantId === "string" ? v.tenantId : undefined, role: typeof v.role === "string" ? role(v.role) : undefined };
    },
    async courses(tenantId: string, page = 1, signal?: AbortSignal) {
      const v = await call("GET", `${t(tenantId)}/courses/list${query({ page, limit: 20 })}`, { signal });
      return paged(v, array(v.courses, course));
    },
    async course(tenantId: string, courseId: string, signal?: AbortSignal): Promise<CourseDetail> {
      const v = await call("GET", `${t(tenantId)}/courses/detail/${id(courseId)}`, { signal });
      const c = object(v.course);
      const studentCount = c.studentCount;
      if (typeof studentCount !== "number") throw invalid();
      return { ...course(c), studentCount, lecturers: array(c.lecturers, person) };
    },
    async students(tenantId: string, courseId: string, signal?: AbortSignal) {
      const v = await call("GET", `${t(tenantId)}/courses/${id(courseId)}/students`, { signal });
      return array(v.students, person);
    },
    async createCourse(tenantId: string, input: { code: string; name: string; description: string }, csrf: string) {
      const v = await call("POST", `${t(tenantId)}/courses/create`, { csrf, body: input });
      return course(v.course);
    },
    async editCourse(tenantId: string, courseId: string, input: { name?: string; description?: string; status?: CourseStatus }, csrf: string) {
      await call("PATCH", `${t(tenantId)}/courses/edit/${id(courseId)}`, { csrf, body: input });
    },
    async deleteCourse(tenantId: string, courseId: string, csrf: string) {
      await call("PATCH", `${t(tenantId)}/courses/delete/${id(courseId)}`, { csrf });
    },
    async assignLecturer(tenantId: string, courseId: string, userId: string, csrf: string) {
      await call("POST", `${t(tenantId)}/courses/${id(courseId)}/assign-lecturer`, { csrf, body: { userId: id(userId) } });
    },
    async removeLecturer(tenantId: string, courseId: string, userId: string, csrf: string) {
      await call("DELETE", `${t(tenantId)}/courses/${id(courseId)}/remove-lecturer/${id(userId)}`, { csrf });
    },
    async enroll(tenantId: string, courseId: string, userId: string, csrf: string) {
      await call("POST", `${t(tenantId)}/courses/${id(courseId)}/enroll`, { csrf, body: { userId: id(userId) } });
    },
    async unenroll(tenantId: string, courseId: string, userId: string, csrf: string) {
      await call("DELETE", `${t(tenantId)}/courses/${id(courseId)}/unenroll/${id(userId)}`, { csrf });
    },
    async profile(tenantId: string, signal?: AbortSignal): Promise<TenantProfile> {
      const t = object((await call("GET", `${BASE}/${id(tenantId)}/detail`, { signal })).tenant);
      const quota = t.quota && typeof t.quota === "object" ? object(t.quota) : {};
      return { name: text(t.name), description: optionalText(t.description), domain: optionalText(t.domain),
        ...(typeof t.plan === "string" ? { plan: t.plan } : {}),
        maxUsers: optionalCount(quota.maxUsers), maxStorageMB: optionalCount(quota.maxStorageMB), maxCourses: optionalCount(quota.maxCourses) };
    },
    async platformTenants(filter: { search?: string; status?: TenantStatus | ""; page?: number }, signal?: AbortSignal) {
      const v = await call("GET", `${BASE}/list${query({ search: filter.search, status: filter.status, page: filter.page, limit: 10 })}`, { signal });
      return paged(v, array(v.tenants, platformTenant));
    },
    async tenantStats(tenantId: string, signal?: AbortSignal): Promise<TenantStats> {
      const stats = object((await call("GET", `${BASE}/stats/${id(tenantId)}`, { signal })).stats);
      const members = object(stats.members), courses = object(stats.courses), enrollments = object(stats.enrollments);
      const byRole = Object.fromEntries(array(members.byRole, raw => { const r = object(raw); return [text(r._id), optionalCount(r.count) ?? 0] as const; }));
      return { members: optionalCount(members.total) ?? 0, byRole, memberQuotaLeft: optionalCount(members.quotaRemaining),
        courses: optionalCount(courses.total) ?? 0, courseQuotaLeft: optionalCount(courses.quotaRemaining), enrollments: optionalCount(enrollments.active) ?? 0 };
    },
    async changeTenantStatus(tenantId: string, status: TenantStatus, csrf: string) {
      await call("PATCH", `${BASE}/change-status/${id(tenantId)}`, { csrf, body: { status } });
    },
    async deleteTenant(tenantId: string, csrf: string) {
      await call("PATCH", `${BASE}/delete/${id(tenantId)}`, { csrf });
    },
    async inviteOwner(tenantId: string, email: string, csrf: string) {
      await call("POST", `${BASE}/owner-invitation/${id(tenantId)}`, { csrf, body: { email: email.trim().toLowerCase() } });
    },
    async updateSettings(tenantId: string, input: { name?: string; description?: string; domain?: string }, csrf: string) {
      await call("PATCH", `${t(tenantId)}/settings`, { csrf, body: input });
    },
    async createTenant(input: { name: string; code?: string; ownerEmail?: string }, csrf: string) {
      const v = await call("POST", `${BASE}/create`, { csrf, body: input });
      return { tenantId: id(object(v.tenant)._id) };
    },
  };
  return api;
}

export type ManagementApi = ReturnType<typeof createManagementApi>;
export const managementApi = createManagementApi();
