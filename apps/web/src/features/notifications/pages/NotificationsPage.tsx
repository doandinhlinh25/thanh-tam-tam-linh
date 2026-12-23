import { Link, Navigate, useSearchParams } from "react-router-dom";
import { useAuthSession } from "../../auth/model/AuthSessionProvider";
import { RetryAction } from "../../auth/components/RetryAction";
import { tenantFromSearchParams } from "../../workspace/model/tenantScope";
import { useShellTenant } from "../../workspace/model/useShellTenant";
import { LiveShell } from "../../../shared/layout/LiveShell";
import { notificationsEnabled } from "../config/notificationsConfig";
import { NotificationsInboxPanel } from "../components/NotificationsInboxPanel";

export function NotificationsPage({ enabled }: { enabled?: boolean }) {
  const { state, session } = useAuthSession();
  const [searchParams] = useSearchParams();
  const tenantId = tenantFromSearchParams(searchParams);
  const active = enabled ?? notificationsEnabled();
  const { tenant, navRole } = useShellTenant(state.phase === "authenticated" ? state.account?.id : undefined, tenantId);

  if (!active) {
    return (
      <main className="real-auth-page">
        <section className="real-auth-card">
          <h1>Hộp thông báo</h1>
          <p>Tính năng thông báo hiện chưa được bật.</p>
          <Link to="/account">Về tài khoản</Link>
        </section>
      </main>
    );
  }

  if (
    ["anonymous", "unavailable", "mfa", "factor-pending", "login-pending"].includes(
      state.phase,
    )
  ) {
    return <Navigate to="/login" replace />;
  }

  if (state.phase === "error") {
    return (
      <main className="real-auth-page">
        <section className="real-auth-card">
          <h1>Hộp thông báo</h1>
          <p role="alert">{state.message}</p>
          <RetryAction retryAt={state.retryAt} onRetry={session.refresh}>
            Thử lại
          </RetryAction>
        </section>
      </main>
    );
  }

  if (state.phase !== "authenticated" || !state.account) {
    return (
      <main className="real-auth-page">
        <p role="status">
          {state.phase === "logout-pending"
            ? "Đang đăng xuất…"
            : "Đang kiểm tra phiên…"}
        </p>
      </main>
    );
  }

  return (
    <LiveShell name={state.account.fullName} userId={state.account.id} tenantId={tenantId} tenantName={tenant?.name} tenantRole={tenant?.role} platformAdmin={state.account.platformRole === "platform_admin"} navRole={navRole} sectionLabel="Hộp thông báo"
      retryAt={state.retryAt} onLogout={session.logout} mainId="notif-main" mainClassName="notif-page-main">
      <div className="notif-page-header">
        <h1>Hộp thông báo</h1>
        <p className="muted-copy">
          Cảnh báo xử lý tài liệu và lời mời tham gia tổ chức dành cho tài khoản của bạn.
        </p>
      </div>
      <section className="panel notif-page-panel" aria-label="Hộp thông báo">
        <NotificationsInboxPanel key={state.account.id} userId={state.account.id} enabled={active} variant="page" />
      </section>
    </LiveShell>
  );
}
