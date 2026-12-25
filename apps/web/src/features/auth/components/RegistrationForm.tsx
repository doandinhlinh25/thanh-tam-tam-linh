import { useEffect, useRef, useState, type FormEvent } from "react";
import type { RegistrationInput } from "../api/authApi.types";
import { Icon } from "../../../shared/ui/Icon";

type FieldErrors = Partial<Record<keyof RegistrationInput, string>>;

/** Mirrors registration input rules without changing legacy login validation. */
export function validateRegistration(values: RegistrationInput): { input: RegistrationInput; errors: FieldErrors } {
  const input = { ...values, fullName: values.fullName.trim(), email: values.email.trim().toLowerCase() };
  const errors: FieldErrors = {};
  if (input.fullName.length < 2 || input.fullName.length > 120) errors.fullName = "Nhập họ và tên từ 2 đến 120 ký tự.";
  if (input.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email)) errors.email = "Nhập địa chỉ email hợp lệ (tối đa 254 ký tự).";
  if (input.password.length < 12 || tooLong(input.password)) {
    errors.password = "Mật khẩu cần ít nhất 12 ký tự và tối đa 72 byte UTF-8.";
  }
  if (!input.confirmPassword || input.confirmPassword !== input.password) errors.confirmPassword = "Mật khẩu xác nhận chưa khớp.";
  return { input, errors };
}

function Rule({ id, met, children }: { id?: string; met: boolean; children: string }) {
  return <small id={id} className={`auth-rule${met ? " is-met" : ""}`}><span aria-hidden="true">{met && <Icon name="check" size={11} />}</span><span>{children}</span>{met && <span className="sr-only"> (đã đạt)</span>}</small>;
}

const tooLong = (password: string) => password.length > 128 || new TextEncoder().encode(password).length > 72;

interface Props {
  pending: boolean;
  disabled?: boolean;
  message?: string;
  emailError?: string;
  retryAt?: number;
  uncertain?: boolean;
  onEdit?: () => void;
  onSubmit: (input: RegistrationInput) => Promise<void>;
}

export function RegistrationForm({ pending, disabled = false, message, emailError, retryAt, uncertain, onEdit, onSubmit }: Props) {
  const [values, setValues] = useState<RegistrationInput>({ fullName: "", email: "", password: "", confirmPassword: "" });
  const [invalid, setInvalid] = useState<FieldErrors>({});
  const [now, setNow] = useState(Date.now);
  const [shown, setShown] = useState(false);
  const lock = useRef(false);
  const alert = useRef<HTMLParagraphElement>(null);
  const email = useRef<HTMLInputElement>(null);
  useEffect(() => { if (emailError) email.current?.focus(); else if (message) alert.current?.focus(); }, [message, emailError]);
  useEffect(() => {
    setNow(Date.now());
    if (!retryAt || retryAt <= Date.now()) return;
    const id = window.setInterval(() => {
      const current = Date.now(); setNow(current);
      if (current >= retryAt) window.clearInterval(id);
    }, 1000);
    return () => window.clearInterval(id);
  }, [retryAt]);
  const delay = Math.max(0, Math.ceil(((retryAt ?? 0) - now) / 1000));
  const change = (key: keyof RegistrationInput, value: string) => {
    setValues(previous => ({ ...previous, [key]: value }));
    setInvalid(previous => ({ ...previous, [key]: undefined }));
    onEdit?.();
  };
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled || pending || lock.current || delay > 0 || uncertain) return;
    const { input, errors } = validateRegistration(values);
    setInvalid(errors);
    const first = (Object.keys(errors) as (keyof RegistrationInput)[])[0];
    if (first) { event.currentTarget.querySelector<HTMLInputElement>(`[name="${first}"]`)?.focus(); return; }
    setShown(false);
    lock.current = true;
    try { await onSubmit(input); } finally { lock.current = false; }
  }
  const matching = !invalid.confirmPassword && values.confirmPassword !== "" && values.confirmPassword === values.password;
  const emailMessage = invalid.email ?? emailError;
  return <form className="auth-form" aria-label="Đăng ký tài khoản" noValidate onSubmit={submit} aria-busy={pending}>
    <div className="auth-field"><label htmlFor="registration-name">Họ và tên</label><input id="registration-name" placeholder="Nguyễn Văn A" name="fullName" autoComplete="name" required maxLength={120} value={values.fullName} disabled={pending || disabled} onChange={e => change("fullName", e.target.value)} aria-invalid={Boolean(invalid.fullName)} aria-describedby={invalid.fullName ? "registration-name-error" : undefined} />{invalid.fullName && <span className="auth-field-error" id="registration-name-error" role="alert">{invalid.fullName}</span>}</div>
    <div className="auth-field"><label htmlFor="registration-email">Email</label><input ref={email} id="registration-email" placeholder="ban@truong.edu.vn" name="email" type="email" autoComplete="email" required maxLength={254} value={values.email} disabled={pending || disabled} onChange={e => change("email", e.target.value)} aria-invalid={Boolean(emailMessage)} aria-describedby={emailMessage ? "registration-email-error" : undefined} />{emailMessage && <span className="auth-field-error" id="registration-email-error" role="alert">{emailMessage}</span>}</div>
    <div className="auth-field"><label htmlFor="registration-password">Mật khẩu</label><div className="auth-password"><input id="registration-password" name="password" type={shown ? "text" : "password"} autoComplete="new-password" required maxLength={128} value={values.password} disabled={pending || disabled} onChange={e => change("password", e.target.value)} aria-invalid={Boolean(invalid.password)} aria-describedby={`registration-password-help${invalid.password ? " registration-password-error" : ""}`} />
      <button type="button" aria-pressed={shown} aria-label="Hiện mật khẩu" disabled={pending || disabled} onClick={() => setShown(value => !value)}><Icon name="eye" size={18} /></button></div>{tooLong(values.password)
      ? <small id="registration-password-help" className="auth-rule is-over">Mật khẩu quá dài, hãy bớt ký tự. Chữ có dấu chiếm nhiều chỗ hơn.</small>
      : <Rule id="registration-password-help" met={values.password.length >= 12}>Ít nhất 12 ký tự</Rule>}{invalid.password && <span className="auth-field-error" id="registration-password-error" role="alert">{invalid.password}</span>}</div>
    <div className="auth-field"><label htmlFor="registration-confirm">Xác nhận mật khẩu</label><input id="registration-confirm" name="confirmPassword" type={shown ? "text" : "password"} autoComplete="new-password" required maxLength={128} value={values.confirmPassword} disabled={pending || disabled} onChange={e => change("confirmPassword", e.target.value)} aria-invalid={Boolean(invalid.confirmPassword)} aria-describedby={invalid.confirmPassword ? "registration-confirm-error" : matching ? "registration-confirm-help" : undefined} />{invalid.confirmPassword && <span className="auth-field-error" id="registration-confirm-error" role="alert">{invalid.confirmPassword}</span>}{matching && <Rule id="registration-confirm-help" met>Hai mật khẩu khớp nhau</Rule>}</div>
    {message && <p className="auth-error" role="alert" ref={alert} tabIndex={-1}>{message}</p>}
    {delay > 0 && <p role="status">Bạn có thể thử lại sau {delay} giây.</p>}
    <button type="submit" className="auth-submit" disabled={disabled || pending || delay > 0 || uncertain}>{pending ? "Đang đăng ký…" : "Tạo tài khoản"}</button>
  </form>;
}
