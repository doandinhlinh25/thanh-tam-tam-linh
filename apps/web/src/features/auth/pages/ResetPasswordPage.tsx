import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import { AuthError, createPasswordApi, type PasswordApi } from "../api/authApi";
import { capturePasswordToken, clearPasswordToken, forgotPasswordPath, passwordEmailAvailable } from "../model/passwordToken";
import { describeRateLimit, focusResult } from "../model/passwordFailure";
import { useAuthSession } from "../model/AuthSessionProvider";

const capture = () => capturePasswordToken(window.location, url => window.history.replaceState(window.history.state, "", url));

export function ResetPasswordPage({ api: providedApi }: { api?: PasswordApi }) {
  const { state, session } = useAuthSession();
  const location = useLocation();
  const [api] = useState(() => providedApi ?? createPasswordApi());
  const [token, setToken] = useState(capture);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [outcome, setOutcome] = useState<"done" | "expired">();

  // A link opened again in the same tab only changes the fragment, without reloading the page. The
  // router does not see the fragment being removed, so look at the address bar on every navigation.
  useEffect(() => {
    if (!window.location.hash) return;
    setToken(capture());
    setOutcome(undefined); setError(""); setPassword(""); setConfirm("");
  }, [location]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (password.length < 12 || password.length > 128 || new TextEncoder().encode(password).length > 72) { setError("Mật khẩu cần ít nhất 12 ký tự và tối đa 72 byte UTF-8."); return; }
    if (confirm !== password) { setError("Mật khẩu xác nhận chưa khớp."); return; }
    setPending(true); setError("");
    try {
      await api.resetPassword(token, password);
      clearPasswordToken(); setPassword(""); setConfirm(""); setOutcome("done");
      // The server drops this browser's session cookie, whoever was signed in.
      session.revalidate();
    } catch (failure) {
      const status = failure instanceof AuthError && failure.kind === "api" ? failure.status : undefined;
      if (status === 400 || status === 404 || status === 409) { clearPasswordToken(); setOutcome("expired"); }
      else setError(describeRateLimit(failure) ?? "Chưa đặt được mật khẩu. Vui lòng thử lại.");
    } finally { setPending(false); }
  }

  const askAgain = passwordEmailAvailable ? <Link to={forgotPasswordPath}>Gửi liên kết mới</Link> : "Hãy liên hệ người đã gửi liên kết cho bạn để nhận liên kết mới.";
  return <main className="real-auth-page"><section className="real-auth-card" aria-label="Đặt mật khẩu">
    <Link className="real-auth-brand" to="/login">EduAssist <small>Trợ lý học tập AI</small></Link>
    <h1>Đặt mật khẩu</h1>
    {state.phase === "unavailable" ? <p role="status">Tính năng tài khoản hiện chưa khả dụng. Vui lòng thử lại sau.</p>
      : outcome === "done" ? <>
        <p role="status" tabIndex={-1} ref={focusResult}>Đã đặt mật khẩu mới. Hãy đăng nhập bằng mật khẩu này.</p>
        <p>Nếu bạn được mời vào tổ chức, sau khi đăng nhập hãy mở lại link trong email mời.</p>
      </> : outcome === "expired" ? <><p role="alert" tabIndex={-1} ref={focusResult}>Liên kết đã hết hạn hoặc đã được dùng.</p><p>{askAgain}</p></>
      : !token ? <><p>Trang này cần liên kết đặt mật khẩu đã gửi cho bạn. Hãy mở lại đúng liên kết đó.</p><p>{askAgain}</p></>
      : <form className="auth-form" aria-label="Đặt mật khẩu mới" noValidate onSubmit={submit} aria-busy={pending}>
        <div className="auth-field"><label htmlFor="new-password">Mật khẩu mới</label><input id="new-password" type="password" autoComplete="new-password" required maxLength={128} value={password} disabled={pending} onChange={event => setPassword(event.target.value)} aria-describedby="new-password-help" /><small id="new-password-help">Ít nhất 12 ký tự, tối đa 72 byte UTF-8. Ký tự có dấu có thể dùng nhiều byte.</small></div>
        <div className="auth-field"><label htmlFor="confirm-password">Xác nhận mật khẩu</label><input id="confirm-password" type="password" autoComplete="new-password" required maxLength={128} value={confirm} disabled={pending} onChange={event => setConfirm(event.target.value)} /></div>
        {error && <p className="auth-error" role="alert">{error}</p>}
        <button type="submit" className="auth-submit" disabled={pending}>{pending ? "Đang lưu…" : "Lưu mật khẩu"}</button>
      </form>}
    <Link className="real-auth-demo-link" to="/login">Về trang đăng nhập</Link>
  </section></main>;
}
