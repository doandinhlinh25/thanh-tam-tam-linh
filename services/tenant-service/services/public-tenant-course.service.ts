import { AuthClient } from "../helpers/auth.helper";
import { PublicReadBudget } from "../helpers/public-tenant-course.helper";
import { PublicReadRequest } from "../dto/request/public-tenant-course.request";
import { PublicReadResult, tenantSummary, courseSummary } from "../dto/response/public-tenant-course.response";
import { PublicReadError } from "../exceptions/public-tenant-course.exception";
import { PUBLIC_READ } from "../configs/public-tenant-course.config";
import { PublicTenantCourseRepository } from "../repositories/public-tenant-course.repository";
import { performance } from "node:perf_hooks";
import { AccountIdentity } from "../interfaces/request.interface";

/** Coordinates verified identity and Tenant-owned reads without trusting client roles. */
export class PublicTenantCourseService {
  /** @param identity Auth introspection adapter. @param snapshot Tenant-only data adapter. */
  constructor(private readonly identity = AuthClient.getIdentity.bind(AuthClient),
    private readonly snapshot = PublicTenantCourseRepository.read) {}

  private async authenticate(cookie: string, budget: PublicReadBudget): Promise<AccountIdentity> {
    const timeoutMs = Math.min(PUBLIC_READ.authTimeoutMs, budget.remaining());
    const started = performance.now();
    try {
      const actor = await this.identity(cookie, timeoutMs);
      if (performance.now() - started >= timeoutMs || budget.signal.aborted)
        throw new PublicReadError("AUTH_SERVICE_UNAVAILABLE");
      budget.remaining();
      if (!/^[a-f0-9]{24}$/.test(actor.id) || !/^[A-Za-z0-9_-]{43}$/.test(actor.tokenId))
        throw new PublicReadError("AUTH_RESPONSE_INVALID");
      return actor;
    } catch (error) {
      if (performance.now() - started >= timeoutMs || budget.signal.aborted)
        throw new PublicReadError("AUTH_SERVICE_UNAVAILABLE");
      throw error;
    }
  }

  /**
   * @param cookie Forwarded session cookie. @param budget Finite request budget.
   * @param parse Input validator, invoked only after authentication.
   * @returns Explicit public metadata. @throws PublicReadError for invalid session/scope/dependency.
   */
  async read(cookie: string, budget: PublicReadBudget, parse: () => PublicReadRequest): Promise<PublicReadResult> {
    const actor = await this.authenticate(cookie, budget);
    const input = parse();
    await this.snapshot(input, actor.id, budget);
    const current = await this.authenticate(cookie, budget);
    if (current.id !== actor.id || current.tokenId !== actor.tokenId || current.csrfHash !== actor.csrfHash)
      throw new PublicReadError("AUTH_RESPONSE_INVALID");
    // Only this fresh whole-query snapshot may become a response. Never reuse old rows/counts.
    const snapshot = await this.snapshot(input, current.id, budget);
    budget.remaining();
    const pagination = { page: input.page, limit: input.limit, total: snapshot.total, totalPages: Math.ceil(snapshot.total / input.limit) };
    if (input.operation === "tenantList") return { tenants: snapshot.rows.map(tenantSummary), pagination };
    if (input.operation === "tenantDetail") return { tenant: tenantSummary(snapshot.rows[0]) };
    if (input.operation === "courseList") return { courses: snapshot.rows.map(courseSummary), pagination };
    if (input.operation === "courseDetail") return { course: courseSummary(snapshot.rows[0]) };
    throw new PublicReadError("RESOURCE_NOT_FOUND");
  }
}
