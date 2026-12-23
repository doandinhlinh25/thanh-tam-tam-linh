import { authReason } from "../config/auth-reason.config";
import Joi from "joi";
import { ServiceError } from "./error.helper";
import { AccountIdentity } from "../interfaces/request.interface";

const accountSchema = Joi.object({
  id: Joi.string().hex().length(24).required(),
  email: Joi.string().email().required(),
  fullName: Joi.string().required()
}).unknown(true);

export interface DirectoryAccount {
  id: string;
  email: string;
  fullName: string;
}

const directorySchema = Joi.array()
  .items(
    Joi.object({
      id: Joi.string().hex().length(24).required(),
      email: Joi.string().email().required(),
      fullName: Joi.string().required()
    }).unknown(true)
  )
  .max(100)
  .required();

/**
 * Attach the display account ({fullName, email}, or {fullName} when emails are hidden) to rows keyed
 * by userId. Missing accounts become null; nothing is stored in Tenant.
 */
export const withAccounts = async <T extends { userId?: unknown }>(rows: T[], options: { email: boolean } = { email: true }) => {
  if (rows.length === 0) return rows.map((row) => ({ ...row, account: null }));
  const directory = await AuthClient.getAccounts(rows.map((row) => String(row.userId)));
  return rows.map((row) => {
    const account = directory.get(String(row.userId).toLowerCase());
    return {
      ...row,
      account: account
        ? options.email
          ? { fullName: account.fullName, email: account.email }
          : { fullName: account.fullName }
        : null
    };
  });
};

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
    const payload = await this.call(route, body, cookie, timeoutMs);
    const { error, value } = accountSchema.validate(payload.account);
    if (payload.code !== "success" || error)
      throw new ServiceError("Auth response không hợp lệ!", 503, authReason.AUTH_RESPONSE_INVALID);
    return value;
  }

  /** Shared transport and status handling; returns the JSON object body. */
  private static async call(route: string, body: object, cookie = "", timeoutMs = 5000) {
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
    return data as { code?: unknown; account?: unknown; accounts?: unknown };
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
   * Directory lookup for display (name/email). Unknown or deleted accounts are absent from the map.
   * Auth failures surface as 503 like other Auth dependencies; callers never get a silently partial list.
   */
  static async getAccounts(userIds: string[]): Promise<Map<string, DirectoryAccount>> {
    const ids = [...new Set(userIds.map((id) => String(id).toLowerCase()))];
    const found = new Map<string, DirectoryAccount>();
    const batches: string[][] = [];
    for (let start = 0; start < ids.length; start += 100) batches.push(ids.slice(start, start + 100));
    // Up to four batches in flight: long lists stay fast without flooding Auth.
    const results: Awaited<ReturnType<typeof AuthClient.call>>[] = [];
    for (let start = 0; start < batches.length; start += 4)
      results.push(...(await Promise.all(batches.slice(start, start + 4).map((userIds) => this.call("/internal/account/lookup-many", { userIds })))));
    for (const payload of results) {
      const { error, value } = directorySchema.validate(payload.accounts);
      if (payload.code !== "success" || error)
        throw new ServiceError("Auth response không hợp lệ!", 503, authReason.AUTH_RESPONSE_INVALID);
      for (const account of value as DirectoryAccount[]) found.set(account.id.toLowerCase(), account);
    }
    return found;
  }

  static async provisionAccount(email: string): Promise<AccountIdentity> {
    return this.request("/internal/account/provision", { email });
  }
}
