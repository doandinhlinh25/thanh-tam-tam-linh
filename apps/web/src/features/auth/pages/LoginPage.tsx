import { useState } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import { signedInPath } from "../model/signedInPath";
import { forgotPasswordPath, passwordEmailAvailable } from "../model/passwordToken";
import { demoEnabled } from "../../demo/config/demoConfig";
import { useAuthSession } from "../model/AuthSessionProvider";
import { AuthEntry } from "../components/AuthEntry";
import { LoginForm } from "../components/LoginForm";
import { MfaForm } from "../components/MfaForm";
import { RetryAction } from "../components/RetryAction";

export function LoginPage() {
  const { state, session } = useAuthSession();
  const location = useLocation();
  const entry = location.state as { email?: unknown; registrationCompleted?: unknown } | null;
  // Retain only the non-secret draft when verification temporarily replaces the form.
  const [emailDraft, setEmailDraft] = useState(() => typeof entry?.email === "string" && entry.email.length <= 254 ? entry.email : "");
  if (state.phase === "authenticated") return <Navigate to={signedInPath()} replace />;
  return <AuthEntry label="Tài khoản EduAssist">
    {!state.challenge && <h1>Đăng nhập</h1>}
    {state.phase === "anonymous" && entry?.registrationCompleted === true && <p role="status">Đăng ký thành công. Vui lòng đăng nhập; quyền tổ chức và khóa học được cấp riêng.</p>}
    {state.phase === "unavailable" ? <p role="status">Đăng nhập tài khoản hiện chưa khả dụng. Vui lòng thử lại sau.</p>
      : state.phase === "checking" || state.phase === "logout-pending" ? <p role="status">Đang kiểm tra phiên…</p>
      : state.phase === "error" ? <><p role="alert">{state.message}</p><RetryAction retryAt={state.retryAt} onRetry={session.refresh}>Thử lại</RetryAction></>
      : state.challenge ? <MfaForm pending={state.phase === "factor-pending"} expiresAt={state.challenge.expiresAt} message={state.message} retryAt={state.retryAt} onSubmit={session.completeFactor} onRestart={session.restart} />
      : <><p>Chào mừng bạn trở lại. Đăng nhập để tiếp tục học.</p><LoginForm defaultEmail={emailDraft} onEmailChange={setEmailDraft} pending={state.phase === "login-pending"} message={state.message} retryAt={state.retryAt} onSubmit={session.login} /></>}
    {passwordEmailAvailable && state.phase === "anonymous" && !state.challenge && <Link className="real-auth-demo-link" to={forgotPasswordPath} state={{ email: emailDraft }}>Quên mật khẩu?</Link>}
    {state.phase === "anonymous" && <div className="auth-entry-switch"><span>Chưa có tài khoản?</span><Link className="auth-entry-secondary" to="/signup">Tạo tài khoản</Link></div>}
    {demoEnabled() && <Link className="real-auth-demo-link" to="/demo/login">Xem bản demo</Link>}
  </AuthEntry>;
}
