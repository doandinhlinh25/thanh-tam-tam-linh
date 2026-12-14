import { useEffect, useRef, useState, type FormEvent } from "react";
import type { FactorInput } from "../api/authApi.types";

export function MfaForm({ pending, expiresAt, message, retryAt, onSubmit, onRestart }: { pending: boolean; expiresAt: number; message?: string; retryAt?: number; onSubmit: (proof: FactorInput) => Promise<void>; onRestart: () => void }) {
  const [recovery, setRecovery] = useState(false);
  const [value, setValue] = useState("");
  const [invalid, setInvalid] = useState("");
  const [now, setNow] = useState(Date.now);
  const input = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const alert = useRef<HTMLParagraphElement>(null);
  const lock = useRef(false);
  useEffect(() => { heading.current?.focus(); const id = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(id); }, []);
  useEffect(() => { if (message) alert.current?.focus(); }, [message]);
  const expired = now >= expiresAt;
  const delay = Math.max(0, Math.ceil(((retryAt ?? 0) - now) / 1000));
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (pending || lock.current || expired || delay) return;
    const proof = value.trim();
    if (!(recovery ? /^[A-Za-z0-9_-]{22}$/ : /^\d{6}$/).test(proof)) { setInvalid(recovery ? "Nhập mã khôi phục gồm 22 ký tự." : "Nhập mã gồm 6 chữ số."); input.current?.focus(); return; }
    setInvalid(""); lock.current = true;
    try { await onSubmit(recovery ? { recoveryCode: proof } : { otp: proof }); }
    finally { setValue(""); lock.current = false; }
  }
  return <form className="auth-form" noValidate aria-label="Xác minh hai bước" aria-busy={pending} onSubmit={submit}>
    <h1 ref={heading} tabIndex={-1}>Xác minh hai bước</h1>
    <p>Nhập mã từ ứng dụng xác thực hoặc dùng mã khôi phục của bạn.</p>
    <div className="auth-field"><label htmlFor="mfa-factor">{recovery ? "Mã khôi phục" : "Mã xác thực"}</label><input ref={input} id="mfa-factor" type="text" inputMode={recovery ? "text" : "numeric"} autoComplete={recovery ? "off" : "one-time-code"} value={value} onChange={(e) => setValue(e.target.value)} disabled={pending || expired} required maxLength={recovery ? 22 : 6} aria-invalid={Boolean(invalid)} aria-describedby={invalid ? "factor-error" : undefined} />{invalid && <span className="auth-field-error" id="factor-error" role="alert">{invalid}</span>}</div>
    {message && <p className="auth-error" ref={alert} role="alert" tabIndex={-1}>{message}</p>}
    {expired && <p role="alert">Bước xác minh đã hết thời gian. Vui lòng đăng nhập lại.</p>}
    {delay > 0 && <p role="status">Bạn có thể thử lại sau {delay} giây.</p>}
    <button type="submit" className="auth-submit" disabled={pending || expired || delay > 0}>{pending ? "Đang xác minh…" : "Xác minh"}</button>
    <button className="real-auth-secondary" type="button" disabled={pending || expired} onClick={() => { setRecovery(!recovery); setValue(""); setInvalid(""); }}>{recovery ? "Dùng mã xác thực" : "Dùng mã khôi phục"}</button>
    <button className="real-auth-secondary" type="button" disabled={pending} onClick={onRestart}>Đăng nhập lại</button>
  </form>;
}
