import { useEffect, useRef, useState } from "react";
import { Navigate, Link, useSearchParams } from "react-router-dom";
import { useAuthSession } from "../model/AuthSessionProvider";
import { RetryAction } from "../components/RetryAction";
import { tenantManagementEnabled, workspaceEnabled } from "../../workspace/config/workspaceConfig";
import { Button } from "../../../shared/ui/Primitives";
import { CreateTenant } from "../../management/pages/OrganizationPage";
import { pathWithTenant, tenantFromSearchParams } from "../../workspace/model/tenantScope";
import { useShellTenant } from "../../workspace/model/useShellTenant";
import { demoEnabled } from "../../demo/config/demoConfig";
import { LiveShell, formatTenantRole, initialsOf } from "../../../shared/layout/LiveShell";

export function AccountPage() {
  const { state, session } = useAuthSession();
  const [copied, setCopied] = useState(false);
  const [searchParams] = useSearchParams();
  const tenantId = tenantFromSearchParams(searchParams);
  const heading = useRef<HTMLHeadingElement>(null);
  const { tenant: selectedTenant, navRole } = useShellTenant(state.phase === "authenticated" ? state.account?.id : undefined, tenantId);
  const activeRoleLabel = formatTenantRole(selectedTenant?.role);

  useEffect(() => { if (state.phase === "authenticated") heading.current?.focus(); }, [state.phase]);
  if (["anonymous", "unavailable", "mfa", "factor-pending", "login-pending"].includes(state.phase)) {
    return <Navigate to="/login" replace />;
  }

  if (state.phase !== "authenticated" || !state.account) {
    return (
      <main className="real-auth-page">
        <section className="real-auth-card">
          <div className="real-account-topbar">
            <Link className="real-auth-brand" to={pathWithTenant("/account", tenantId)}>
              EduAssist <small>Trợ lý học tập AI</small>
            </Link>
          </div>
          <h1 ref={heading} tabIndex={-1}>Tài khoản của bạn</h1>
          {state.phase === "checking" || state.phase === "logout-pending" ? (
            <p role="status">{state.phase === "logout-pending" ? "Đang đăng xuất…" : "Đang kiểm tra phiên…"}</p>
          ) : (
            <>
              <p role="alert">{state.message}</p>
              <RetryAction retryAt={state.retryAt} onRetry={session.refresh}>Thử lại</RetryAction>
            </>
          )}
          {demoEnabled() && <Link className="real-auth-demo-link" to="/demo/login">Xem bản demo</Link>}
        </section>
      </main>
    );
  }

  return (
    <LiveShell name={state.account.fullName} userId={state.account.id} tenantId={tenantId}
      tenantName={selectedTenant?.name} tenantRole={selectedTenant?.role} navRole={navRole} sectionLabel="Tài khoản" mainClassName="live-account-main">
      <section className="panel live-account-card">
        <div className="live-account-hero">
          <div className="live-account-avatar" aria-hidden="true">{initialsOf(state.account.fullName)}</div>
          <div className="live-account-heading">
            <h1 ref={heading} tabIndex={-1}>Tài khoản của bạn</h1>
            <p className="muted-copy">Thông tin đăng nhập và tổ chức bạn đang làm việc.</p>
          </div>
        </div>

        <dl className="live-account-details">
          <div>
            <dt>Họ và tên</dt>
            <dd>{state.account.fullName}</dd>
          </div>
          <div>
            <dt>Email</dt>
            <dd>{state.account.email}</dd>
          </div>
          {tenantManagementEnabled() && <div>
            <dt>Mã tài khoản</dt>
            <dd className="live-account-id"><code>{state.account.id}</code>
              <Button onClick={() => { void navigator.clipboard?.writeText(state.account!.id).then(() => setCopied(true)); }}>{copied ? "Đã chép" : "Chép mã tài khoản"}</Button></dd>
          </div>}
          {selectedTenant && (
            <div>
              <dt>Tổ chức</dt>
              <dd>{selectedTenant.name} <span className="live-role-badge">{activeRoleLabel}</span></dd>
            </div>
          )}
          <div>
            <dt>Xác minh hai bước</dt>
            <dd>
              <span className={`live-mfa-pill ${state.account.mfaEnabled ? "is-enabled" : "is-disabled"}`}>
                {state.account.mfaEnabled ? "Đã bật" : "Chưa bật"}
              </span>
            </dd>
          </div>
        </dl>
        {tenantManagementEnabled() && state.account.platformRole === "platform_admin" && <CreateTenant userId={state.account.id} />}

        {state.message && <p className="auth-error" role="alert">{state.message}</p>}

        <div className="live-account-footer">
          {workspaceEnabled() && (
            <Link className="button button-primary" to={pathWithTenant("/workspace", tenantId)}>
              Mở không gian tài liệu
            </Link>
          )}
          {demoEnabled() && <Link className="real-auth-demo-link" to="/demo/login">Xem bản demo</Link>}
          <div className="live-account-logout">
            <RetryAction retryAt={state.retryAt} onRetry={session.logout}>Đăng xuất</RetryAction>
          </div>
        </div>
      </section>
    </LiveShell>
  );
}
