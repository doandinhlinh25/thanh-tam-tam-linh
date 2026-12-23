import { useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import { createPasswordApi, type PasswordApi } from "../api/authApi";
import { describeRateLimit, focusResult } from "../model/passwordFailure";
import { useAuthSession } from "../model/AuthSessionProvider";

export function ForgotPasswordPage({ api: providedApi }: { api?: PasswordApi }) {
  const { state } = useAuthSession();
  const entry = useLocation().state as { email?: unknown } | null;
  const [api] = useState(() => providedApi ?? createPasswordApi());
  const [email, setEmail] = useState(() => typeof entry?.email === "string" && entry.email.length <= 254 ? entry.email : "");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [sentTo, setSentTo] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const normalized = email.trim().toLowerCase();
    if (normalized.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) { setError("Nhập địa chỉ email hợp lệ (tối đa 254 ký tự)."); return; }
    setPending(true); setError("");
    try { await api.forgotPassword(normalized); setSentTo(normalized); }
    catch (failure) { setError(describeRateLimit(failure) ?? "Chưa gửi được yêu cầu. Vui lòng thử lại sau."); }
    finally { setPending(false); }
  }

  return <main className="real-auth-page"><section className="real-auth-card" aria-label="Quên mật khẩu">
    <Link className="real-auth-brand" to="/login">EduAssist <small>Trợ lý học tập AI</small></Link>
    <h1>Quên mật khẩu</h1>
    {state.phase === "unavailable" ? <p role="status">Tính năng tài khoản hiện chưa khả dụng. Vui lòng thử lại sau.</p>
      : sentTo ? <>
        {/* The server answers the same for every address, so never claim that an account exists. */}
        <p role="status" tabIndex={-1} ref={focusResult}>Nếu <strong>{sentTo}</strong> có tài khoản, liên kết đặt lại mật khẩu sẽ được gửi tới email đó. Liên kết dùng được trong 30 phút.</p>
        <p>Chưa thấy email? Hãy xem cả mục thư rác.</p>
        <button type="button" className="auth-submit" onClick={() => setSentTo("")}>Gửi lại</button>
      </> : <>
        <p>Nhập email tài khoản để nhận liên kết đặt lại mật khẩu.</p>
        <form className="auth-form" aria-label="Yêu cầu đặt lại mật khẩu" noValidate onSubmit={submit} aria-busy={pending}>
          <div className="auth-field"><label htmlFor="forgot-email">Email</label><input id="forgot-email" name="email" type="email" autoComplete="username" required maxLength={254} value={email} disabled={pending} onChange={event => setEmail(event.target.value)} /></div>
          {error && <p className="auth-error" role="alert">{error}</p>}
          <button type="submit" className="auth-submit" disabled={pending}>{pending ? "Đang gửi…" : "Gửi liên kết"}</button>
        </form>
      </>}
    <Link className="real-auth-demo-link" to="/login">Về trang đăng nhập</Link>
  </section></main>;
}
