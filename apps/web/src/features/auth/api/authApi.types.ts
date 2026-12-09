export interface AuthAccount {
  id: string; email: string; fullName: string;
  platformRole: "user" | "platform_admin"; isSuperAdmin: boolean; mfaEnabled: boolean;
}
export interface LoginInput { email: string; password: string; rememberPassword: boolean }
export interface RegistrationInput { fullName: string; email: string; password: string; confirmPassword: string }
/** Registration creates an ordinary account, never an authenticated session. */
export interface RegisteredAccount {
  id: string; fullName: string; email: string;
  platformRole: "user"; status: "active"; emailVerifiedAt: null;
}
export type FactorInput = { otp: string; recoveryCode?: never } | { recoveryCode: string; otp?: never };
export type LoginResult = { kind: "session"; csrfToken: string } | { kind: "mfa"; challengeToken: string; expiresIn: number };
export interface AuthApi {
  register(input: RegistrationInput): Promise<RegisteredAccount>;
  login(input: LoginInput): Promise<LoginResult>;
  completeMfaLogin(challengeToken: string, proof: FactorInput): Promise<{ csrfToken: string }>;
  getMe(signal?: AbortSignal): Promise<AuthAccount>;
  getCsrf(signal?: AbortSignal): Promise<string>;
  logout(csrfToken: string): Promise<void>;
}
