import { Link, Navigate } from "react-router-dom";
import { useAuthSession } from "../../auth/model/AuthSessionProvider";
import { RetryAction } from "../../auth/components/RetryAction";
import { workspaceEnabled } from "../../workspace/config/workspaceConfig";
import { notificationsEnabled } from "../config/notificationsConfig";
import { NotificationsInboxPanel } from "../components/NotificationsInboxPanel";

export function NotificationsPage({ enabled }: { enabled?: boolean }) {
  const { state, session } = useAuthSession();
  const active = enabled ?? notificationsEnabled();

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
    <div className="live-workspace">
      <a className="skip-link" href="#notif-main">
        Đến nội dung chính
      </a>
      <header className="live-header">
        <Link className="real-auth-brand" to="/account">
          Minh Tâm
        </Link>
        <span>{state.account.fullName}</span>
        {workspaceEnabled() && <Link to="/workspace">Không gian tài liệu</Link>}
        <Link to="/account">Tài khoản</Link>
        <RetryAction retryAt={state.retryAt} onRetry={session.logout}>
          Đăng xuất
        </RetryAction>
      </header>
      <main id="notif-main" className="live-main notif-page-main">
        <div className="notif-page-header">
          <h1>Hộp thông báo</h1>
          <p className="muted-copy">
            Cảnh báo xử lý tài liệu và lời mời tham gia tổ chức dành cho tài
            khoản của bạn.
          </p>
        </div>
        <section className="panel notif-page-panel" aria-label="Hộp thông báo">
          <NotificationsInboxPanel
            key={state.account.id}
            userId={state.account.id}
            enabled={active}
            variant="page"
          />
        </section>
      </main>
    </div>
  );
}
