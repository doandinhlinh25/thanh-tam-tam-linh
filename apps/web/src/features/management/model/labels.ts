import { ApiError } from "../../../shared/api/apiError";
import { ManagementError, type Account, type CourseStatus, type TenantStatus, type Member, type Person, type TenantRole, type Invitation } from "../api/managementApi";

export const ROLE_LABELS: Record<TenantRole, string> = { tenant_owner: "Chủ sở hữu", tenant_admin: "Quản trị viên", lecturer: "Giảng viên", student: "Sinh viên" };
export const COURSE_STATUS_LABELS: Record<CourseStatus, string> = { active: "Đang mở", draft: "Bản nháp", archived: "Đã lưu trữ" };
export const TENANT_STATUS_LABELS: Record<TenantStatus, string> = { active: "Đang hoạt động", inactive: "Tạm ngưng", suspended: "Bị khóa" };
export const MEMBER_STATUS_LABELS: Record<string, string> = { active: "Đang hoạt động", inactive: "Tạm ngưng", suspended: "Bị khóa", revoked: "Đã thu hồi" };
export const INVITATION_STATUS_LABELS: Record<string, string> = { pending: "Đang chờ", accepted: "Đã nhận", rejected: "Từ chối", expired: "Hết hạn", revoked: "Đã hủy" };

/** A tenant_admin may manage lecturers and students only; the server enforces the same rule. */
export const manageableRoles = (actor: TenantRole): TenantRole[] =>
  actor === "tenant_owner" ? ["tenant_owner", "tenant_admin", "lecturer", "student"] : actor === "tenant_admin" ? ["lecturer", "student"] : [];
export const invitableRoles = (actor: TenantRole): TenantRole[] => manageableRoles(actor).filter(r => r !== "tenant_owner");

/**
 * Names people from the account fields the lists carry, then from accepted invitations (an older
 * Tenant sends neither name nor email). The id ending is the last resort.
 */
export function personNames(people: Person[], invitations: Invitation[], self: { id: string; name: string }) {
  // One person can come from several lists and not every list sends both fields, so merge them.
  const accounts = new Map<string, Account>();
  for (const p of people) if (p.account) accounts.set(p.userId, { ...accounts.get(p.userId), ...p.account });
  const invited = new Map(invitations.filter(i => i.acceptedBy).map(i => [i.acceptedBy!, i.email]));
  const email = (userId: string) => accounts.get(userId)?.email ?? invited.get(userId);
  const name = (userId: string) => userId === self.id ? `${self.name} (bạn)`
    : accounts.get(userId)?.fullName ?? email(userId) ?? `Tài khoản …${userId.slice(-6)}`;
  return Object.assign(name, {
    /** Shown under the name when it says something the name does not. */
    email: (userId: string) => { const value = email(userId); return value && value !== name(userId) ? value : ""; },
  });
}

export const activeMembers = (members: Member[]) => members.filter(m => m.status !== "revoked");

export function describeManagementError(error: unknown): string {
  if (!(error instanceof ApiError)) return "Không thực hiện được. Hãy thử lại.";
  const server = error instanceof ManagementError ? error.serverMessage : undefined;
  if (error.status === 401) return "Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.";
  if (error.status === 403 || error.status === 404 || error.status === 409) return server ?? "Bạn không thực hiện được thao tác này.";
  if (error.status === 429) return "Bạn thao tác quá nhanh. Hãy chờ một lát rồi thử lại.";
  if (error.status === 400) return "Thông tin chưa hợp lệ. Hãy kiểm tra lại các ô đã nhập.";
  if (error.status && error.status >= 500) return "Dịch vụ tổ chức tạm thời không sẵn sàng. Hãy thử lại sau.";
  return "Không thực hiện được. Hãy kiểm tra kết nối rồi thử lại.";
}
