import { ApiError } from "../../../shared/api/apiError";
import { sendHttp, isAborted, type HttpOptions } from "../../../shared/api/httpTransport";
import type { AuthApi, LoginResult } from "./authApi.types";

export class AuthError extends ApiError {
  constructor(message: string, kind: ApiError["kind"], status?: number, readonly reasonCode?: string, readonly retryAfter?: number) {
    super(message, kind, status);
  }
}
const record = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): v is string => typeof v === "string" && v.length > 0;
const invalid = (status: number) => new AuthError("Phản hồi xác thực không đúng định dạng.", "invalid-response", status);

/** Only a decoded Auth failure from a session read proves an anonymous session. */
export const isAnonymous = (error: unknown) => error instanceof AuthError && error.kind === "api" && error.status === 401;

function createRequest(options: HttpOptions) {
  return async function request(path: string, init: RequestInit = {}) {
    const response = await sendHttp(`/api/v1/auth${path}`, { ...init, cache: "no-store" }, options);
    let body: unknown;
    try { body = await response.json(); }
    catch (error) {
      if (isAborted(error, init.signal)) throw new AuthError("Yêu cầu đã bị hủy.", "aborted", response.status);
      if (!response.ok) throw new AuthError("Dịch vụ xác thực chưa khả dụng.", "http", response.status);
      throw invalid(response.status);
    }
    const delay = response.headers?.get("Retry-After");
    const retryAfter = delay && /^\d+$/.test(delay) && Number.isSafeInteger(Number(delay)) && Number(delay) > 0 ? Number(delay) : undefined;
    if (record(body) && body.code === "error" && text(body.message) && (body.reasonCode === undefined || text(body.reasonCode))) {
      throw new AuthError("Không thể hoàn tất yêu cầu xác thực.", "api", response.status, body.reasonCode as string | undefined, retryAfter);
    }
    if (!response.ok) throw new AuthError("Dịch vụ xác thực chưa khả dụng.", "http", response.status);
    if (!record(body) || body.code !== "success") throw invalid(response.status);
    return { body, status: response.status };
  };
}
const post = (data: unknown): RequestInit => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });

/** Operation-specific decoder for the checked-in Auth account contract. */
export function createAuthApi(options: HttpOptions = {}): AuthApi {
  const request = createRequest(options);
  const sessionResult = ({ body, status }: { body: Record<string, unknown>; status: number }) => {
    if (status !== 200 || !text(body.message) || !text(body.csrfToken)) throw invalid(status);
    return { csrfToken: body.csrfToken };
  };
  return {
    async register(input) {
      const { body, status } = await request("/register", post({
        fullName: input.fullName, email: input.email,
        password: input.password, confirmPassword: input.confirmPassword,
      }));
      const a = body.account;
      if (status !== 201 || !text(body.message) || !record(a)
        || typeof a.id !== "string" || !/^[a-f0-9]{24}$/.test(a.id)
        || typeof a.fullName !== "string" || a.fullName.trim().length < 2 || a.fullName.length > 120
        || typeof a.email !== "string" || a.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a.email)
        || a.platformRole !== "user" || a.status !== "active" || a.emailVerifiedAt !== null) throw invalid(status);
      return { id: a.id, fullName: a.fullName, email: a.email, platformRole: a.platformRole, status: a.status, emailVerifiedAt: a.emailVerifiedAt };
    },
    async login(input): Promise<LoginResult> {
      const result = await request("/login", post(input));
      if (result.status === 202) {
        const data = result.body.data;
        if (!record(data) || data.mfaRequired !== true || typeof data.challengeToken !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(data.challengeToken) || data.expiresIn !== 300) throw invalid(result.status);
        return { kind: "mfa", challengeToken: data.challengeToken, expiresIn: data.expiresIn };
      }
      return { kind: "session", ...sessionResult(result) };
    },
    async completeMfaLogin(challengeToken, proof) { return sessionResult(await request("/login/2fa", post({ challengeToken, ...proof }))); },
    async getMe(signal) {
      const { body, status } = await request("/me", { signal });
      const a = body.account;
      if (status !== 200 || !record(a) || !text(a.id) || !text(a.email) || typeof a.fullName !== "string" || (a.platformRole !== "user" && a.platformRole !== "platform_admin") || typeof a.isSuperAdmin !== "boolean" || typeof a.mfaEnabled !== "boolean") throw invalid(status);
      // Copy only the profile fields consumed by this slice. Never map to DemoUser.
      return { id: a.id, email: a.email, fullName: a.fullName, platformRole: a.platformRole, isSuperAdmin: a.isSuperAdmin, mfaEnabled: a.mfaEnabled };
    },
    async getCsrf(signal) {
      // Source-derived: account.controller.ts csrfGet; live requires versioned /csrf handoff.
      const { body, status } = await request("/csrf", { signal });
      if (status !== 200 || !text(body.csrfToken)) throw invalid(status);
      return body.csrfToken;
    },
    async logout(csrfToken) {
      const { body, status } = await request("/logout", { method: "POST", headers: { "X-CSRF-Token": csrfToken } });
      if (status !== 200 || !text(body.message)) throw invalid(status);
    },
  };
}

/** The two signed-out password operations. Neither needs a session or a CSRF token. */
export interface PasswordApi {
  forgotPassword(email: string): Promise<void>;
  resetPassword(token: string, password: string): Promise<void>;
}

export function createPasswordApi(options: HttpOptions = {}): PasswordApi {
  const request = createRequest(options);
  return {
    async forgotPassword(email) { await request("/password/forgot", post({ email })); },
    // The server also requires the confirmation; the form only calls this once both entries match.
    async resetPassword(token, password) { await request("/password/reset", post({ token, password, confirmPassword: password })); },
  };
}
