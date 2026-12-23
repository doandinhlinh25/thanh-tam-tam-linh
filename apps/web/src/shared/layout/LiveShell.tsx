import { useEffect, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { routes } from "../../app/routes";
import { RetryAction } from "../../features/auth/components/RetryAction";
import { evaluationManagementEnabled } from "../../features/evaluation/config/evaluationConfig";
import { NotificationBell } from "../../features/notifications/components/NotificationBell";
import type { TenantSummary } from "../../features/workspace/api/workspaceApi.types";
import {
  activityAuditEnabled,
  activityAuditPath,
  aiUsageEnabled,
  aiUsagePath,
  conversationLibraryEnabled,
  conversationLibraryPath,
  courseChatEnabled,
  courseChatPath,
  personalEnabled,
  coursesPath,
  membersPath,
  organizationPath,
  platformPath,
  tenantManagementEnabled,
  personalPath,
  workspaceEnabled,
} from "../../features/workspace/config/workspaceConfig";
import { pathWithTenant } from "../../features/workspace/model/tenantScope";
import { Icon, type IconName } from "../ui/Icon";

const TENANT_ROLE_LABELS: Record<TenantSummary["role"], string> = {
  tenant_owner: "Chủ sở hữu",
  tenant_admin: "Quản trị viên",
  lecturer: "Giảng viên",
  student: "Sinh viên",
};

export function formatTenantRole(role?: TenantSummary["role"]): string | null {
  return role ? TENANT_ROLE_LABELS[role] : null;
}

export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "U";
  if (parts.length === 1) return parts[0].slice(0, 2).toLocaleUpperCase("vi");
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toLocaleUpperCase("vi");
}

interface NavItem { path: string; label: string; icon: IconName }

/** Menu entries the role may open. Without a confirmed role only the safe entry points are offered. */
function navGroups(role?: TenantSummary["role"], platformAdmin = false): { title: string; items: NavItem[] }[] {
  const staff = Boolean(role && role !== "student");
  const audit = role === "tenant_owner" || role === "tenant_admin";
  const learn: NavItem[] = [];
  const manage: NavItem[] = [];
  if (tenantManagementEnabled()) {
    if (audit) manage.push({ path: membersPath, label: "Thành viên", icon: "users" });
    if (staff) manage.push({ path: coursesPath, label: "Môn học", icon: "course" });
    if (role === "tenant_owner") manage.push({ path: organizationPath, label: "Tổ chức", icon: "settings" });
  }
  if (workspaceEnabled() && staff) learn.push({ path: "/workspace/dashboard", label: "Tổng quan", icon: "overview" });
  if (role && courseChatEnabled()) learn.push({ path: courseChatPath, label: "Hỏi đáp AI", icon: "sparkles" });
  if (workspaceEnabled()) learn.push(role ? { path: "/workspace/documents", label: "Tài liệu", icon: "file" } : { path: "/workspace", label: "Không gian tài liệu", icon: "file" });
  // Personal files are the "Của tôi" tab of Tài liệu; they only get their own entry when course documents are off.
  if (role && personalEnabled() && !workspaceEnabled()) learn.push({ path: personalPath, label: "Tài liệu", icon: "file" });
  if (role && conversationLibraryEnabled()) learn.push({ path: conversationLibraryPath, label: "Lịch sử hội thoại", icon: "feedback" });
  if (staff && evaluationManagementEnabled()) manage.push({ path: routes.admin.evaluation, label: "Đánh giá AI", icon: "sparkles" });
  if (staff && aiUsageEnabled()) manage.push({ path: aiUsagePath, label: "Báo cáo AI", icon: "trend" });
  if (audit && activityAuditEnabled()) manage.push({ path: activityAuditPath, label: "Nhật ký hoạt động", icon: "clock" });
  const platform: NavItem[] = platformAdmin && tenantManagementEnabled() ? [{ path: platformPath, label: "Quản trị nền tảng", icon: "settings" }] : [];
  return [{ title: "Học tập", items: learn }, { title: "Quản lý", items: manage }, { title: "Nền tảng", items: platform }].filter(group => group.items.length > 0);
}

export function LiveShell({
  name,
  userId,
  tenantId,
  tenantName,
  tenantRole,
  navRole = tenantRole,
  platformAdmin = false,
  sectionLabel,
  scope,
  retryAt,
  onLogout,
  mainId = "live-main",
  mainClassName = "",
  children,
}: {
  name: string;
  userId: string;
  tenantId: string;
  tenantName?: string;
  tenantRole?: TenantSummary["role"];
  /** Role used to build the menu when no single tenant is confirmed yet. */
  navRole?: TenantSummary["role"];
  /** Shows the platform menu; the server checks the role on every call. */
  platformAdmin?: boolean;
  sectionLabel: string;
  scope?: ReactNode;
  retryAt?: number;
  onLogout?: () => Promise<void>;
  mainId?: string;
  mainClassName?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const roleLabel = formatTenantRole(tenantRole);

  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  return (
    <div className="live-workspace live-shell">
      <a className="skip-link" href={`#${mainId}`}>Đến nội dung chính</a>
      <aside id="live-nav" className={`live-side${open ? " is-open" : ""}`} aria-label="Điều hướng không gian làm việc">
        <div className="live-side-head">
          <Link className="live-brand" to={pathWithTenant(workspaceEnabled() ? "/workspace" : "/account", tenantId)}>
            <span className="live-brand-mark" aria-hidden="true"><Icon name="sparkles" size={18} /></span>
            <span className="live-brand-text"><strong>EduAssist</strong><small>Trợ lý học tập AI</small></span>
          </Link>
          <button type="button" className="icon-button live-side-close" aria-label="Đóng menu điều hướng" onClick={() => setOpen(false)}>
            <Icon name="close" size={17} />
          </button>
        </div>

        {scope}

        <nav className="live-side-nav" aria-label="Danh mục chức năng">
          {navGroups(navRole, platformAdmin).map(group => (
            <div key={group.title}>
              <p className="live-side-label">{group.title}</p>
              {group.items.map(item => (
                <Link key={item.path} to={pathWithTenant(item.path, tenantId)} aria-current={pathname === item.path || (item.path === "/workspace/documents" && pathname === personalPath) ? "page" : undefined} onClick={() => setOpen(false)}>
                  <Icon name={item.icon} size={18} />
                  <span>{item.label}</span>
                </Link>
              ))}
            </div>
          ))}
        </nav>

        <div className="live-side-foot">
          <Link className="live-side-user" to={pathWithTenant("/account", tenantId)} aria-label="Tài khoản" aria-current={pathname === "/account" ? "page" : undefined}>
            <span className="live-side-avatar" aria-hidden="true">{initialsOf(name)}</span>
            <span className="live-side-user-text">{pathname === "/account" ? <strong>Tài khoản</strong> : <strong>{name}</strong>}<small>{roleLabel ?? "Đang đăng nhập"}</small></span>
          </Link>
          {onLogout && (
            <div className="live-side-logout">
              <RetryAction retryAt={retryAt} onRetry={onLogout}>Đăng xuất</RetryAction>
            </div>
          )}
        </div>
      </aside>
      {open && <button type="button" className="live-side-backdrop" aria-label="Đóng điều hướng" onClick={() => setOpen(false)} />}

      <div className="live-column">
        <header className="live-topbar">
          <button type="button" className="live-menu-trigger" aria-label="Mở menu điều hướng" aria-expanded={open} aria-controls="live-nav" onClick={() => setOpen(true)}>
            <Icon name="menu" size={18} />
          </button>
          <span className="live-breadcrumb" aria-label="Vị trí hiện tại">
            {tenantName && <><span className="live-breadcrumb-parent">{tenantName}</span><Icon name="chevron" size={13} /></>}
            <strong>{sectionLabel}</strong>
          </span>
          <NotificationBell userId={userId} />
        </header>
        <main id={mainId} className={`live-main ${mainClassName}`.trim()}>{children}</main>
      </div>
    </div>
  );
}
