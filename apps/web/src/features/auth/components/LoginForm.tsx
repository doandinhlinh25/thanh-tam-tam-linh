import { useEffect, useRef, useState, type FormEvent } from "react";
import type { LoginInput } from "../api/authApi.types";
import { Icon } from "../../../shared/ui/Icon";

export function LoginForm({ pending, message, retryAt, onSubmit, defaultEmail = "", onEmailChange }: { pending: boolean; message?: string; retryAt?: number; onSubmit: (input: LoginInput) => Promise<void>; defaultEmail?: string; onEmailChange?: (email: string) => void }) {
  const [email, setEmail] = useState(defaultEmail);
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(false);
  const [shown, setShown] = useState(false);
  const [now, setNow] = useState(Date.now);
  const [invalid, setInvalid] = useState<Record<string, string>>({});
  const alert = useRef<HTMLParagraphElement>(null);
  const lock = useRef(false);
  useEffect(() => { if (message) alert.current?.focus(); }, [message]);
  useEffect(() => { if (!retryAt) return; const id = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(id); }, [retryAt]);
  const delay = Math.max(0, Math.ceil(((retryAt ?? 0) - now) / 1000));
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || lock.current || delay) return;
    const normalized = email.trim().toLowerCase();
    const errors: Record<string, string> = {};
    if (!normalized || normalized.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) errors.email = "Nhập địa chỉ email hợp lệ (tối đa 254 ký tự).";
    if (!password || password.length > 128) errors.password = "Nhập mật khẩu từ 1 đến 128 ký tự.";
    setInvalid(errors);
    if (Object.keys(errors).length) { event.currentTarget.querySelector<HTMLInputElement>(`[name="${Object.keys(errors)[0]}"]`)?.focus(); return; }
    setShown(false);
    lock.current = true;
    try { await onSubmit({ email: normalized, password, rememberPassword: remember }); }
    finally { lock.current = false; }
  }
  return <form className="auth-form" aria-label="Đăng nhập tài khoản" noValidate onSubmit={submit} aria-busy={pending}>
    <div className="auth-field"><label htmlFor="real-email">Email</label><input id="real-email" name="email" type="email" autoComplete="username" required maxLength={254} value={email} disabled={pending} onChange={(e) => { setEmail(e.target.value); onEmailChange?.(e.target.value); }} aria-invalid={Boolean(invalid.email)} aria-describedby={invalid.email ? "email-error" : undefined} />{invalid.email && <span className="auth-field-error" id="email-error" role="alert">{invalid.email}</span>}</div>
    <div className="auth-field"><label htmlFor="real-password">Mật khẩu</label><div className="auth-password"><input id="real-password" name="password" type={shown ? "text" : "password"} autoComplete="current-password" required maxLength={128} value={password} disabled={pending} onChange={(e) => setPassword(e.target.value)} aria-invalid={Boolean(invalid.password)} aria-describedby={invalid.password ? "password-error" : undefined} />
      <button type="button" aria-pressed={shown} aria-label="Hiện mật khẩu" disabled={pending} onClick={() => setShown(value => !value)}><Icon name="eye" size={18} /></button></div>{invalid.password && <span className="auth-field-error" id="password-error" role="alert">{invalid.password}</span>}</div>
    <label className="real-auth-check"><input type="checkbox" checked={remember} disabled={pending} onChange={(e) => setRemember(e.target.checked)} /> Duy trì đăng nhập</label>
    {message && <p className="auth-error" role="alert" ref={alert} tabIndex={-1}>{message}</p>}
    {delay > 0 && <p role="status">Bạn có thể thử lại sau {delay} giây.</p>}
    <button type="submit" className="auth-submit" disabled={pending || delay > 0}>{pending ? "Đang đăng nhập…" : "Đăng nhập"}</button>
  </form>;
}
