import { useEffect, useRef } from "react";
import { Navigate, Link } from "react-router-dom";
import { useAuthSession } from "../model/AuthSessionProvider";
import { RetryAction } from "../components/RetryAction";
import {
  activityAuditEnabled,
  activityAuditPath,
  aiUsageEnabled,
  aiUsagePath,
  conversationLibraryEnabled,
  conversationLibraryPath,
  personalEnabled,
  personalPath,
  workspaceEnabled,
} from "../../workspace/config/workspaceConfig";
import { evaluationManagementEnabled } from "../../evaluation/config/evaluationConfig";
import { NotificationBell } from "../../notifications/components/NotificationBell";
import { routes } from "../../../app/routes";

export function AccountPage() {
  const { state, session } = useAuthSession();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (state.phase === "authenticated") heading.current?.focus(); }, [state.phase]);
  if (["anonymous", "unavailable", "mfa", "factor-pending", "login-pending"].includes(state.phase)) return <Navigate to="/login" replace />;
  return <main className="real-auth-page"><section className="real-auth-card">
    <div className="real-account-topbar">
      <Link className="real-auth-brand" to="/login">Minh Tâm</Link>
      {state.phase === "authenticated" && state.account && <NotificationBell userId={state.account.id} />}
    </div>
    <h1 ref={heading} tabIndex={-1}>Tài khoản của bạn</h1>
    {state.phase === "checking" || state.phase === "logout-pending" ? <p role="status">{state.phase === "logout-pending" ? "Đang đăng xuất…" : "Đang kiểm tra phiên…"}</p>
      : state.phase === "error" ? <><p role="alert">{state.message}</p><RetryAction retryAt={state.retryAt} onRetry={session.refresh}>Thử lại</RetryAction></>
      : state.account && <>
        <dl className="real-account-details"><dt>Họ và tên</dt><dd>{state.account.fullName}</dd><dt>Email</dt><dd>{state.account.email}</dd><dt>Xác minh hai bước</dt><dd>{state.account.mfaEnabled ? "Đã bật" : "Chưa bật"}</dd></dl>
        {workspaceEnabled() && <Link className="button button-primary" to="/workspace">Mở không gian tài liệu</Link>}
        {personalEnabled() && <Link className="button" to={personalPath}>Tài liệu cá nhân</Link>}
        {evaluationManagementEnabled() && <Link className="button" to={routes.admin.evaluation}>Đánh giá AI</Link>}
        {aiUsageEnabled() && <Link className="button" to={aiUsagePath}>Báo cáo AI</Link>}
        {activityAuditEnabled() && <Link className="button" to={activityAuditPath}>Nhật ký hoạt động</Link>}
        {conversationLibraryEnabled() && <Link className="button" to={conversationLibraryPath}>Lịch sử hội thoại</Link>}
        {state.message && <p className="auth-error" role="alert">{state.message}</p>}
        <RetryAction retryAt={state.retryAt} onRetry={session.logout}>Đăng xuất</RetryAction>
      </>}
    <Link className="real-auth-demo-link" to="/demo/login">Xem bản demo</Link>
  </section></main>;
}
