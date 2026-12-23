import { ApiError } from "../../../shared/api/apiError";
import { ManagementError, type CourseStatus, type Member, type TenantRole, type Invitation } from "../api/managementApi";

export const ROLE_LABELS: Record<TenantRole, string> = { tenant_owner: "Chủ sở hữu", tenant_admin: "Quản trị viên", lecturer: "Giảng viên", student: "Sinh viên" };
export const COURSE_STATUS_LABELS: Record<CourseStatus, string> = { active: "Đang mở", draft: "Bản nháp", archived: "Đã lưu trữ" };
export const MEMBER_STATUS_LABELS: Record<string, string> = { active: "Đang hoạt động", inactive: "Tạm ngưng", suspended: "Bị khóa", revoked: "Đã thu hồi" };
export const INVITATION_STATUS_LABELS: Record<string, string> = { pending: "Đang chờ", accepted: "Đã nhận", rejected: "Từ chối", expired: "Hết hạn", revoked: "Đã hủy" };

/** A tenant_admin may manage lecturers and students only; the server enforces the same rule. */
export const manageableRoles = (actor: TenantRole): TenantRole[] =>
  actor === "tenant_owner" ? ["tenant_owner", "tenant_admin", "lecturer", "student"] : actor === "tenant_admin" ? ["lecturer", "student"] : [];
export const invitableRoles = (actor: TenantRole): TenantRole[] => manageableRoles(actor).filter(r => r !== "tenant_owner");

/**
 * The member list carries account ids only. An email is known when the person joined through an
 * invitation; everyone else is shown by the end of their account id.
 */
export function personNames(invitations: Invitation[], self: { id: string; name: string }) {
  const emails = new Map(invitations.filter(i => i.acceptedBy).map(i => [i.acceptedBy!, i.email]));
  return (userId: string) => userId === self.id ? `${self.name} (bạn)` : emails.get(userId) ?? `Tài khoản …${userId.slice(-6)}`;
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
