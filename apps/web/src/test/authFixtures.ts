// Synthetic test-only fixtures from auth-account.v1.yaml. /csrf is source-derived.
import type { AuthAccount } from "../features/auth/api/authApi.types";
export const account: AuthAccount = { id: "account-test-1", email: "member@example.test", fullName: "Người học thử", platformRole: "user", isSuperAdmin: false, mfaEnabled: false };
export const signedIn = { code: "success", message: "OK", csrfToken: "synthetic-csrf" };
export const challenge = { code: "success", data: { mfaRequired: true, challengeToken: "c".repeat(43), expiresIn: 300 } };
export const registered = { code: "success", message: "Đăng ký thành công! Vui lòng đăng nhập.", account: {
  id: "507f1f77bcf86cd799439011", fullName: account.fullName, email: account.email,
  platformRole: "user", status: "active", emailVerifiedAt: null,
} } as const;
