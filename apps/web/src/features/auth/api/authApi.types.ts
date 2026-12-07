export interface AuthAccount {
  id: string; email: string; fullName: string;
  platformRole: "user" | "platform_admin"; isSuperAdmin: boolean; mfaEnabled: boolean;
}
export interface LoginInput { email: string; password: string; rememberPassword: boolean }
export type FactorInput = { otp: string; recoveryCode?: never } | { recoveryCode: string; otp?: never };
export type LoginResult = { kind: "session"; csrfToken: string } | { kind: "mfa"; challengeToken: string; expiresIn: number };
export interface AuthApi {
  login(input: LoginInput): Promise<LoginResult>;
  completeMfaLogin(challengeToken: string, proof: FactorInput): Promise<{ csrfToken: string }>;
  getMe(signal?: AbortSignal): Promise<AuthAccount>;
  getCsrf(signal?: AbortSignal): Promise<string>;
  logout(csrfToken: string): Promise<void>;
}
