import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { ApiError } from "../../../shared/api/apiError";
import { AuthError, createAuthApi } from "../api/authApi";
import type { AuthApi, RegistrationInput } from "../api/authApi.types";
import { RegistrationForm } from "../components/RegistrationForm";
import { RetryAction } from "../components/RetryAction";
import { signedInPath } from "../model/signedInPath";
import { demoEnabled } from "../../demo/config/demoConfig";
import { useAuthSession } from "../model/AuthSessionProvider";

export function SignupPage({ api: providedApi }: { api?: Pick<AuthApi, "register"> }) {
  const { state, session } = useAuthSession();
  const navigate = useNavigate();
  const [api] = useState(() => providedApi ?? createAuthApi());
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string>();
  const [emailError, setEmailError] = useState<string>();
  const [retryAt, setRetryAt] = useState<number>();
  const [uncertain, setUncertain] = useState(false);
  const [submittedEmail, setSubmittedEmail] = useState("");
  const [formStarted, setFormStarted] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const generation = useRef(0);
  const active = useRef(false);
  const locked = useRef(false);
  useEffect(() => { active.current = true; return () => { active.current = false; generation.current += 1; }; }, []);
  useEffect(() => {
    if (state.phase === "anonymous" && !formStarted) {
      setFormStarted(true);
      heading.current?.focus();
    }
  }, [state.phase, formStarted]);

  async function register(input: RegistrationInput) {
    if (!active.current || locked.current || session.getSnapshot().phase !== "anonymous" || uncertain || (retryAt ?? 0) > Date.now()) return;
    locked.current = true;
    const current = ++generation.current;
    const isCurrent = () => active.current && generation.current === current;
    setPending(true); setMessage(undefined); setEmailError(undefined); setSubmittedEmail(input.email);
    try {
      const created = await api.register(input);
      if (!isCurrent() || session.getSnapshot().phase === "authenticated") return;
      if (created.email.toLowerCase() !== input.email.toLowerCase()) throw new AuthError("Unconfirmed registration identity", "invalid-response", 201);
      navigate("/login", { replace: true, state: { registrationCompleted: true, email: created.email } });
    } catch (error) {
      if (!isCurrent()) return;
      if (error instanceof AuthError && error.kind === "api" && error.status === 429) {
        setRetryAt(error.retryAfter ? Date.now() + error.retryAfter * 1000 : undefined);
        setMessage("Quá nhiều yêu cầu đăng ký. Vui lòng thử lại sau.");
      } else if (error instanceof AuthError && error.kind === "api" && error.status === 403 && error.reasonCode === "REGISTRATION_DISABLED") {
        setMessage("Đăng ký tài khoản đang tạm đóng. Bạn vẫn có thể đăng nhập bằng tài khoản đã có.");
      } else if (error instanceof AuthError && error.kind === "api" && error.status === 409 && error.reasonCode === "REGISTRATION_EMAIL_UNAVAILABLE") {
        setEmailError("Email này không thể sử dụng để đăng ký. Hãy đăng nhập nếu bạn đã có tài khoản.");
      } else if (error instanceof AuthError && error.kind === "api" && [400, 413].includes(error.status ?? 0)) {
        setMessage("Thông tin đăng ký chưa được chấp nhận. Hãy kiểm tra các trường và thử lại.");
      } else if (error instanceof ApiError && error.status !== undefined && error.status >= 400 && error.status < 500) {
        setMessage("Yêu cầu đăng ký chưa được cho phép hoặc dịch vụ chưa khả dụng. Vui lòng thử lại sau.");
      } else {
        setUncertain(true);
        setMessage("Chưa xác nhận được kết quả đăng ký. Tài khoản có thể đã được tạo; hãy thử đăng nhập hoặc chọn thử lại một cách chủ động.");
      }
    } finally {
      if (isCurrent()) { locked.current = false; setPending(false); }
    }
  }

  if (state.phase === "authenticated") return <Navigate to={signedInPath()} replace />;
  if (["mfa", "factor-pending", "login-pending"].includes(state.phase)) return <Navigate to="/login" replace />;
  return <main className="real-auth-page"><section className="real-auth-card" aria-label="Tạo tài khoản EduAssist">
    <Link className="real-auth-brand" to="/login">EduAssist <small>Trợ lý học tập AI</small></Link>
    <h1 ref={heading} tabIndex={-1}>Tạo tài khoản</h1>
    {state.phase === "unavailable" ? <p role="status">Đăng ký tài khoản hiện chưa khả dụng. Vui lòng thử lại sau.</p>
      : state.phase === "checking" || state.phase === "logout-pending" ? <p role="status">Đang kiểm tra phiên…</p>
      : state.phase === "error" ? <><p role="alert">{state.message}</p><RetryAction retryAt={state.retryAt} onRetry={session.refresh}>Thử lại</RetryAction></>
      : null}
    {/* Keep the same form instance through background checks/errors; secrets remain form-local. */}
    {state.phase !== "unavailable" && (formStarted || state.phase === "anonymous") && <>
        <p>Tạo tài khoản, sau đó đăng nhập để tiếp tục. Quyền tổ chức và khóa học được cấp riêng.</p>
        <RegistrationForm pending={pending} disabled={state.phase !== "anonymous"} message={message} emailError={emailError} retryAt={retryAt} uncertain={uncertain} onSubmit={register} onEdit={() => { setEmailError(undefined); if (!uncertain) setMessage(undefined); }} />
        {uncertain && <button className="real-auth-secondary" type="button" disabled={state.phase !== "anonymous" || pending} onClick={() => { setUncertain(false); setMessage(undefined); }}>Cho phép thử lại đăng ký</button>}
      </>}
    <Link className="real-auth-demo-link" to="/login" state={submittedEmail ? { email: submittedEmail } : undefined}>Đăng nhập</Link>
    {demoEnabled() && <Link className="real-auth-demo-link" to="/demo/login">Xem bản demo</Link>}
  </section></main>;
}
