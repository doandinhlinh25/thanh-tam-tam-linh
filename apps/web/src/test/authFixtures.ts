// Synthetic test-only fixtures from auth-account.v1.yaml. /csrf is source-derived.
import type { AuthAccount } from "../features/auth/api/authApi.types";
export const account: AuthAccount = { id: "account-test-1", email: "member@example.test", fullName: "Người học thử", platformRole: "user", isSuperAdmin: false, mfaEnabled: false };
export const signedIn = { code: "success", message: "OK", csrfToken: "synthetic-csrf" };
export const challenge = { code: "success", data: { mfaRequired: true, challengeToken: "c".repeat(43), expiresIn: 300 } };
