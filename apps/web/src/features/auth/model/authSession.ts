import { ApiError } from "../../../shared/api/apiError";
import { AuthError, isAnonymous } from "../api/authApi";
import type { AuthAccount, AuthApi, FactorInput, LoginInput } from "../api/authApi.types";

export type AuthPhase = "unavailable" | "checking" | "anonymous" | "login-pending" | "mfa" | "factor-pending" | "authenticated" | "logout-pending" | "error";
export interface AuthState {
  phase: AuthPhase;
  account?: AuthAccount;
  challenge?: { token: string; expiresAt: number };
  message?: string;
  retryAt?: number;
}

/** One in-memory owner for server identity. Secrets never enter query/persistent storage. */
export class AuthSession {
  private state: AuthState;
  private listeners = new Set<() => void>();
  private generation = 0;
  private read?: AbortController;
  private active = false;
  private locked = false;
  private csrf?: string;
  private expectedEmail?: string;
  // Reconciliation reads must not discard the cooldown of the failed logout POST.
  private logoutRetryAt?: number;
  constructor(private api: AuthApi, private enabled: boolean, private clearCache: () => void = () => {}) {
    this.state = { phase: enabled ? "checking" : "unavailable" };
  }
  getSnapshot = () => this.state;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private set(state: AuthState) { this.state = state; this.listeners.forEach((listener) => listener()); }
  private next() { this.read?.abort(); this.read = new AbortController(); this.generation += 1; return this.generation; }
  private current(generation: number) { return this.active && generation === this.generation; }
  private clear() { this.csrf = undefined; this.expectedEmail = undefined; this.clearCache(); }
  start() { this.active = true; if (this.enabled) void this.refresh(); }
  dispose() { this.active = false; this.next(); this.locked = false; this.logoutRetryAt = undefined; this.clear(); this.set({ phase: this.enabled ? "checking" : "unavailable" }); }
  private error(error: unknown, fallback: string) {
    if (error instanceof AuthError && error.status === 429) {
      return { message: "Quá nhiều yêu cầu. Vui lòng thử lại sau.", retryAt: error.retryAfter ? Date.now() + error.retryAfter * 1000 : undefined };
    }
    if (error instanceof ApiError && error.kind === "api" && error.status === 403) return { message: "Yêu cầu chưa được cho phép. Vui lòng thử lại hoặc liên hệ hỗ trợ." };
    return { message: fallback };
  }
  private async verify(generation: number, expectedEmail?: string, notice?: string) {
    const signal = this.read!.signal;
    try {
      const account = await this.api.getMe(signal);
      if (!this.current(generation)) return;
      const csrf = await this.api.getCsrf(signal);
      if (!this.current(generation)) return;
      if (expectedEmail && account.email.toLowerCase() !== expectedEmail.toLowerCase()) {
        this.clear();
        this.set({ phase: "error", message: "Phiên tài khoản đã thay đổi. Hãy kiểm tra lại phiên trước khi tiếp tục." });
        return;
      }
      this.clearCache();
      this.csrf = csrf;
      this.expectedEmail = undefined;
      if ((this.logoutRetryAt ?? 0) <= Date.now()) this.logoutRetryAt = undefined;
      this.set({ phase: "authenticated", account, message: notice, retryAt: this.logoutRetryAt });
    } catch (error) {
      if (!this.current(generation)) return;
      this.clear();
      if (isAnonymous(error)) {
        this.logoutRetryAt = undefined;
        this.set({ phase: "anonymous", message: expectedEmail ? "Chưa xác nhận được đăng nhập. Vui lòng đăng nhập lại." : undefined });
      }
      else this.set({ phase: "error", ...this.error(error, "Chưa kiểm tra được phiên. Vui lòng thử lại.") });
    }
  }
  refresh = async () => {
    if (!this.enabled || !this.active || this.locked) return;
    if (this.state.phase === "error" && (this.state.retryAt ?? 0) > Date.now()) return;
    const generation = this.next();
    this.clear();
    this.set({ phase: "checking" });
    await this.verify(generation);
  };
  revalidate = () => {
    if (["authenticated", "anonymous", "error"].includes(this.state.phase)) void this.refresh();
  };
  /** Runs an authenticated write using the private CSRF token without exposing it to React state. */
  withCsrf = async <T>(userId: string, write: (csrf: string) => Promise<T>): Promise<T> => {
    if (!this.active || this.locked || this.state.phase !== "authenticated" || this.state.account?.id !== userId || !this.csrf) {
      throw new ApiError("Phiên đăng nhập đã hết hạn.", "api", 401, "SESSION_INVALID");
    }
    return write(this.csrf);
  };
  login = async (input: LoginInput) => {
    if (!this.active || this.locked || this.state.phase !== "anonymous" || (this.state.retryAt ?? 0) > Date.now()) return;
    this.locked = true;
    const generation = this.next();
    this.clear();
    this.expectedEmail = input.email;
    this.set({ phase: "login-pending" });
    try {
      const result = await this.api.login(input);
      if (!this.current(generation)) return;
      if (result.kind === "mfa") this.set({ phase: "mfa", challenge: { token: result.challengeToken, expiresAt: Date.now() + result.expiresIn * 1000 } });
      else { this.set({ phase: "checking" }); await this.verify(generation, input.email); }
    } catch (error) {
      if (!this.current(generation)) return;
      if (error instanceof AuthError && error.kind === "api") {
        this.expectedEmail = undefined;
        this.set({ phase: "anonymous", ...this.error(error, error.status === 401 ? "Email hoặc mật khẩu chưa đúng, hoặc tài khoản chưa khả dụng." : "Không thể đăng nhập. Vui lòng thử lại.") });
      } else { this.set({ phase: "checking" }); await this.verify(generation, input.email); }
    } finally { if (this.current(generation)) this.locked = false; }
  };
  completeFactor = async (proof: FactorInput) => {
    const challenge = this.state.challenge;
    if (!this.active || this.locked || this.state.phase !== "mfa" || !challenge || (this.state.retryAt ?? 0) > Date.now()) return;
    if (challenge.expiresAt <= Date.now()) { this.restart(); return; }
    this.locked = true;
    const generation = this.next();
    const expected = this.expectedEmail;
    this.set({ phase: "factor-pending", challenge });
    try {
      await this.api.completeMfaLogin(challenge.token, proof);
      if (!this.current(generation)) return;
      this.set({ phase: "checking" });
      await this.verify(generation, expected);
    } catch (error) {
      if (!this.current(generation)) return;
      if (error instanceof AuthError && error.kind === "api") this.set({ phase: "mfa", challenge, ...this.error(error, "Không thể xác minh mã. Hãy thử lại hoặc đăng nhập lại.") });
      else { this.set({ phase: "checking" }); await this.verify(generation, expected); }
    } finally { if (this.current(generation)) this.locked = false; }
  };
  expireChallenge = () => {
    if (!this.locked && this.state.phase === "mfa" && (this.state.challenge?.expiresAt ?? Infinity) <= Date.now()) {
      this.next(); this.clear(); this.set({ phase: "anonymous", message: "Bước xác minh đã hết thời gian. Vui lòng đăng nhập lại." });
    }
  };
  restart = () => {
    if (this.locked || !this.active) return;
    this.next(); this.clear(); this.set({ phase: "anonymous" });
  };
  logout = async () => {
    if (!this.active || this.locked || this.state.phase !== "authenticated" || !this.csrf || (this.logoutRetryAt ?? 0) > Date.now()) return;
    this.locked = true;
    const csrf = this.csrf;
    const generation = this.next();
    this.clearCache();
    this.set({ phase: "logout-pending" });
    try {
      await this.api.logout(csrf);
      if (!this.current(generation)) return;
      this.logoutRetryAt = undefined;
      this.clear(); this.set({ phase: "anonymous" });
    } catch (error) {
      if (!this.current(generation)) return;
      const feedback = this.error(error, "Chưa đăng xuất được. Vui lòng thử lại.");
      this.logoutRetryAt = feedback.retryAt;
      this.set({ phase: "checking" });
      await this.verify(generation, undefined, feedback.message);
    } finally { if (this.current(generation)) this.locked = false; }
  };
}
