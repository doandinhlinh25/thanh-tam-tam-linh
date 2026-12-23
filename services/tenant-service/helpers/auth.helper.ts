import { authReason } from "../config/auth-reason.config";
import Joi from "joi";
import { ServiceError } from "./error.helper";
import { AccountIdentity } from "../interfaces/request.interface";

const accountSchema = Joi.object({
  id: Joi.string().hex().length(24).required(),
  email: Joi.string().email().required(),
  fullName: Joi.string().required()
}).unknown(true);

interface DisplayAccount { id: string; email?: string; fullName: string }

/** Longest a list waits for names, however many batches it needs. */
const DISPLAY_LOOKUP_MS = 4000;

const displayAccountsSchema = Joi.object({
  code: Joi.string().valid("success").required(),
  accounts: Joi.array()
    .items(Joi.object({
      id: Joi.string().hex().length(24).required(),
      email: Joi.string(),
      fullName: Joi.string().allow("").required()
    }).unknown(true))
    .required()
}).unknown(true);

/** Tenant chỉ gọi API Auth, không kết nối database tài khoản. */
export class AuthClient {
  private static isTransportFailure(error: unknown): boolean {
    const visited = new Set<object>();
    let current: unknown = error;
    while (current !== null && typeof current === "object" && !visited.has(current)) {
      visited.add(current);
      const failure = current as { name?: unknown; code?: unknown; cause?: unknown };
      if (failure.name === "TimeoutError" || failure.name === "AbortError" || current instanceof TypeError ||
          (typeof failure.code === "string" && failure.code.startsWith("UND_ERR_"))) return true;
      current = failure.cause;
    }
    return false;
  }

  private static responseFailure(error: unknown): ServiceError {
    return this.isTransportFailure(error)
      ? new ServiceError("Không thể xác minh tài khoản!", 503, authReason.AUTH_SERVICE_UNAVAILABLE)
      : new ServiceError("Auth response không hợp lệ!", 503, authReason.AUTH_RESPONSE_INVALID);
  }

  private static async request(route: string, body: object, cookie = "", timeoutMs = 5000) {
    let response: globalThis.Response;
    try {
      response = await fetch(new URL(route, process.env.AUTH_SERVICE_URL), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + process.env.AUTH_TENANT_TOKEN,
          Cookie: cookie
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs)
      });
    } catch {
      throw new ServiceError(
        "Auth service chưa sẵn sàng!",
        503,
        authReason.AUTH_SERVICE_UNAVAILABLE
      );
    }
    if (response.status === 401) {
      let failure: { code?: string; reasonCode?: string };
      try {
        failure = (await response.json()) as typeof failure;
      } catch (error) {
        throw this.responseFailure(error);
      }
      if (
        failure?.code === "error" &&
        failure.reasonCode === authReason.SESSION_INVALID &&
        route === "/internal/auth/introspect"
      )
        throw new ServiceError("Phiên đăng nhập không hợp lệ!", 401, authReason.SESSION_INVALID);
      if (failure?.code === "error" && failure.reasonCode === authReason.SERVICE_CREDENTIAL_INVALID)
        throw new ServiceError(
          "Credential kết nối Auth không hợp lệ!",
          503,
          authReason.AUTH_SERVICE_CREDENTIAL_INVALID
        );
      throw new ServiceError("Auth response không hợp lệ!", 503, authReason.AUTH_RESPONSE_INVALID);
    }
    if (response.status === 404) throw new ServiceError("Không tìm thấy tài khoản!", 404);
    if (response.status === 409) throw new ServiceError("Tài khoản không thể nhận lời mời!", 409);
    if (!response.ok)
      throw new ServiceError(
        "Không thể xác minh tài khoản!",
        503,
        authReason.AUTH_SERVICE_UNAVAILABLE
      );
    let data: unknown;
    try {
      data = await response.json();
    } catch (error) {
      throw this.responseFailure(error);
    }
    if (data === null || typeof data !== "object" || Array.isArray(data))
      throw new ServiceError("Auth response không hợp lệ!", 503, authReason.AUTH_RESPONSE_INVALID);
    const payload = data as { code?: unknown; account?: unknown };
    const { error, value } = accountSchema.validate(payload.account);
    if (payload.code !== "success" || error)
      throw new ServiceError("Auth response không hợp lệ!", 503, authReason.AUTH_RESPONSE_INVALID);
    return value;
  }

  static async getIdentity(cookie: string, timeoutMs = 5000): Promise<AccountIdentity> {
    if (!cookie) throw new ServiceError("Vui lòng đăng nhập!", 401, authReason.SESSION_INVALID);
    const account = await this.request("/internal/auth/introspect", {}, cookie, timeoutMs);
    const { error } = Joi.object({
      platformRole: Joi.string().valid("user", "platform_admin").required(),
      tokenId: Joi.string()
        .pattern(/^[A-Za-z0-9_-]{43}$/)
        .required(),
      csrfHash: Joi.string().hex().length(64).required()
    })
      .unknown(true)
      .validate(account);
    if (error)
      throw new ServiceError("Auth identity không hợp lệ!", 503, authReason.AUTH_RESPONSE_INVALID);
    return account;
  }

  static async getAccount(userId: string): Promise<AccountIdentity> {
    return this.request("/internal/account/lookup", { userId });
  }

  /**
   * Adds `account` (name and email) to each row that has a `userId`. Names are only decoration:
   * when Auth cannot answer, the rows are returned unchanged instead of failing the list.
   */
  static async withAccounts<T extends { userId: unknown }>(
    rows: T[],
    fields: ReadonlyArray<"fullName" | "email"> = ["fullName", "email"]
  ): Promise<(T & { account?: Partial<DisplayAccount> })[]> {
    const accounts = await this.displayAccounts(rows.map(row => String(row.userId)));
    return rows.map(row => {
      const found = accounts.get(String(row.userId));
      if (!found) return row;
      // A provisioned account is named after its email until renamed; without email access, omit it.
      if (!fields.includes("email") && found.email &&
          found.fullName.toLowerCase() === found.email.split("@")[0].toLowerCase()) return row;
      return { ...row, account: Object.fromEntries(fields.map(field => [field, found[field]])) };
    });
  }

  private static async displayAccounts(userIds: string[]): Promise<Map<string, DisplayAccount>> {
    const ids = [...new Set(userIds)];
    const found = new Map<string, DisplayAccount>();
    const deadline = AbortSignal.timeout(DISPLAY_LOOKUP_MS);
    try {
      for (let start = 0; start < ids.length; start += 100) {
        const response = await fetch(new URL("/internal/account/lookup-many", process.env.AUTH_SERVICE_URL), {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + process.env.AUTH_TENANT_TOKEN
          },
          body: JSON.stringify({ userIds: ids.slice(start, start + 100) }),
          signal: deadline
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const { error, value } = displayAccountsSchema.validate(await response.json());
        if (error) throw new Error("unexpected response");
        for (const account of value.accounts as DisplayAccount[]) found.set(account.id, account);
      }
    } catch (error) {
      // Auth unreachable, slow or refusing: the caller keeps the ids.
      console.warn("Account names unavailable:", error instanceof Error ? error.message : "unknown error");
    }
    return found;
  }

  static async provisionAccount(email: string): Promise<AccountIdentity> {
    return this.request("/internal/account/provision", { email });
  }
}
