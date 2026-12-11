import { AuthClient } from "../helpers/auth.helper";
import { PublicReadBudget } from "../helpers/public-tenant-course.helper";
import { PublicReadRequest } from "../dto/request/public-tenant-course.request";
import { PublicReadResult, tenantSummary, courseSummary } from "../dto/response/public-tenant-course.response";
import { PublicReadError } from "../exceptions/public-tenant-course.exception";
import { PUBLIC_READ } from "../configs/public-tenant-course.config";
import { PublicTenantCourseRepository } from "../repositories/public-tenant-course.repository";

/** Coordinates verified identity and Tenant-owned reads without trusting client roles. */
export class PublicTenantCourseService {
  /** @param identity Auth introspection adapter. @param snapshot Tenant-only data adapter. */
  constructor(private readonly identity = AuthClient.getIdentity.bind(AuthClient),
    private readonly snapshot = PublicTenantCourseRepository.read) {}

  /**
   * @param cookie Forwarded session cookie. @param budget Finite request budget.
   * @param parse Input validator, invoked only after authentication.
   * @returns Explicit public metadata. @throws PublicReadError for invalid session/scope/dependency.
   */
  async read(cookie: string, budget: PublicReadBudget, parse: () => PublicReadRequest): Promise<PublicReadResult> {
    const actor = await this.identity(cookie, Math.min(PUBLIC_READ.authTimeoutMs, budget.remaining()));
    const input = parse();
    const snapshot = await this.snapshot(input, actor.id, budget);
    budget.remaining();
    const pagination = { page: input.page, limit: input.limit, total: snapshot.total, totalPages: Math.ceil(snapshot.total / input.limit) };
    if (input.operation === "tenantList") return { tenants: snapshot.rows.map(tenantSummary), pagination };
    if (input.operation === "tenantDetail") return { tenant: tenantSummary(snapshot.rows[0]) };
    if (input.operation === "courseList") return { courses: snapshot.rows.map(courseSummary), pagination };
    if (input.operation === "courseDetail") return { course: courseSummary(snapshot.rows[0]) };
    throw new PublicReadError("RESOURCE_NOT_FOUND");
  }
}
