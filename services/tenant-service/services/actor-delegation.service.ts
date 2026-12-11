import Joi from "joi";
import { formatInstant, parseInstant } from "@saas/common";
import { ACTOR_DELEGATION, DelegationAudience } from "../configs/actor-delegation.config";
import { DelegatedCourseRequest } from "../dto/request/actor-delegation.request";
import { ActorDelegationError } from "../exceptions/actor-delegation.exception";
import { CourseService } from "./course.service";

const id = Joi.string().hex().length(24).required();
const responseSchema = Joi.object({
  successful: Joi.valid(true).required(),
  error: Joi.valid(null).required(),
  data: Joi.object({
    actorId: id,
    tenantId: id,
    courseId: id,
    action: Joi.valid("chat:ask").required(),
    audience: Joi.string().valid("retrieval", "document").required(),
    expiresAt: Joi.string().required()
  }).required()
});

/** Auth identity proof + existing live CourseService policy; never a membership reimplementation. */
export class ActorDelegationService {
  /** @returns Allowed actor/scope only when Auth and current course ACL both succeed. */
  static async authorize(
    reference: string,
    scope: DelegatedCourseRequest,
    audience: DelegationAudience
  ) {
    const actor = await this.introspect(reference, scope, audience);
    if (
      !(await CourseService.canAccessCourse(
        scope.tenantId,
        scope.courseId,
        actor.actorId,
        ACTOR_DELEGATION.action
      ))
    ) {
      throw new ActorDelegationError(
        "COURSE_ACCESS_DENIED",
        "Actor không có quyền chat:ask hiện tại trong môn học!"
      );
    }
    if (parseInstant(actor.expiresAt).getTime() <= Date.now())
      throw new ActorDelegationError("ACTOR_DELEGATION_INVALID", "Delegation đã hết hạn!");
    return { allowed: true, ...actor, checkedAt: formatInstant(new Date()) };
  }

  private static async introspect(
    reference: string,
    scope: DelegatedCourseRequest,
    audience: DelegationAudience
  ): Promise<{
    actorId: string;
    tenantId: string;
    courseId: string;
    action: "chat:ask";
    audience: DelegationAudience;
    expiresAt: string;
  }> {
    let response: globalThis.Response;
    let payload: unknown;
    // Bound headers AND body, including responses delivered after an event-loop stall.
    const controller = new AbortController();
    const deadline = performance.now() + ACTOR_DELEGATION.timeoutMs;
    const timeout = setTimeout(() => controller.abort(), ACTOR_DELEGATION.timeoutMs);
    const checkDeadline = () => {
      if (controller.signal.aborted || performance.now() >= deadline) {
        controller.abort();
        throw new ActorDelegationError(
          "AUTH_DEPENDENCY_UNAVAILABLE",
          "Không đọc được response Auth trong thời hạn!",
          503
        );
      }
    };
    try {
      try {
        response = await fetch(new URL(ACTOR_DELEGATION.authPath, process.env.AUTH_SERVICE_URL), {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + process.env.AUTH_TENANT_TOKEN,
            "X-Actor-Delegation": reference
          },
          body: JSON.stringify({ ...scope, audience }),
          redirect: "error",
          signal: controller.signal
        });
      } catch {
        throw new ActorDelegationError(
          "AUTH_DEPENDENCY_UNAVAILABLE",
          "Không thể xác minh delegation qua Auth!",
          503
        );
      }
      checkDeadline();
      if (response.status === 401) {
        await response.body?.cancel().catch(() => undefined);
        throw new ActorDelegationError(
          "AUTH_SERVICE_CREDENTIAL_INVALID",
          "Credential Tenant–Auth không hợp lệ!",
          503
        );
      }
      try {
        payload = await response.json();
      } catch (error) {
        checkDeadline();
        if (error instanceof SyntaxError)
          throw new ActorDelegationError(
            "AUTH_RESPONSE_INVALID",
            "Auth trả response không hợp lệ!",
            503
          );
        throw new ActorDelegationError(
          "AUTH_DEPENDENCY_UNAVAILABLE",
          "Không đọc được response Auth trong thời hạn!",
          503
        );
      }
      checkDeadline();
    } finally {
      clearTimeout(timeout);
    }
    const denial = payload as {
      successful?: boolean;
      data?: unknown;
      error?: { errorCode?: string };
    };
    const errorCode = denial?.error?.errorCode;
    if (
      response.status === 403 &&
      denial?.successful === false &&
      denial.data === null &&
      ACTOR_DELEGATION.deniedCodes.some((code) => code === errorCode)
    )
      throw new ActorDelegationError(errorCode!, "Auth từ chối Actor Delegation!", 403);
    if (!response.ok)
      throw new ActorDelegationError(
        "AUTH_DEPENDENCY_UNAVAILABLE",
        "Auth chưa sẵn sàng để xác minh delegation!",
        503
      );
    const { value, error } = responseSchema.validate(payload, {
      allowUnknown: false,
      convert: false
    });
    if (
      error ||
      value.data.tenantId !== scope.tenantId ||
      value.data.courseId !== scope.courseId ||
      value.data.action !== scope.action ||
      value.data.audience !== audience
    )
      throw new ActorDelegationError(
        "AUTH_RESPONSE_INVALID",
        "Auth trả ngữ cảnh delegation không hợp lệ!",
        503
      );
    let expiresAt: number;
    try {
      expiresAt = parseInstant(value.data.expiresAt).getTime();
    } catch {
      throw new ActorDelegationError(
        "AUTH_RESPONSE_INVALID",
        "Auth trả thời hạn delegation không hợp lệ!",
        503
      );
    }
    if (expiresAt <= Date.now())
      throw new ActorDelegationError("ACTOR_DELEGATION_INVALID", "Delegation đã hết hạn!");
    return value.data;
  }
}
