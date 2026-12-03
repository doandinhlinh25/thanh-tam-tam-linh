import jwt, { JwtPayload } from "jsonwebtoken";
import { createHmac } from "node:crypto";
import { formatInstant } from "@saas/common";
import { ACTOR_DELEGATION } from "../configs/actor-delegation.config";
import { getJwtSecret } from "../config/jwt.config";
import { DelegationScope } from "../dto/request/actor-delegation.request";
import { ActorDelegationError } from "../exceptions/actor-delegation.exception";
import { AuthService } from "./auth.service";
import ActorDelegation from "../models/actor-delegation.model";
import { createToken, hashToken, compareSecret } from "../helpers/token.helper";
import { ServiceError } from "../helpers/error.helper";

/** Auth owns identity proof only. Tenant must still authorize the live scope on every use. */
export class ActorDelegationService {
  /** @returns Opaque reference bound to a verified actor; no downstream browser cookie/JWT. */
  static async issue(token: unknown, csrf: string | undefined, scope: DelegationScope) {
    const seconds = Number(
      process.env.AUTH_ACTOR_DELEGATION_TTL_SECONDS || ACTOR_DELEGATION.defaultTtlSeconds
    );
    if (
      !Number.isInteger(seconds) ||
      seconds < ACTOR_DELEGATION.minTtlSeconds ||
      seconds > ACTOR_DELEGATION.maxTtlSeconds
    )
      throw new ActorDelegationError(
        "ACTOR_DELEGATION_UNAVAILABLE",
        "Thời hạn delegation chưa được cấu hình đúng!",
        503
      );
    let decoded: JwtPayload;
    let identity;
    try {
      if (typeof token !== "string") throw new ServiceError("Missing session", 401);
      const value = jwt.verify(token, getJwtSecret(), { algorithms: ["HS256"] });
      if (typeof value === "string") throw new ServiceError("Invalid session", 401);
      decoded = value;
      identity = await AuthService.getIdentity(decoded);
    } catch (error) {
      if (
        error instanceof jwt.JsonWebTokenError ||
        (error instanceof ServiceError && error.status === 401)
      )
        throw new ActorDelegationError("SESSION_INVALID", "Phiên đăng nhập không hợp lệ!", 401);
      throw error;
    }
    if (!csrf || !compareSecret(hashToken(csrf), identity.csrfHash))
      throw new ActorDelegationError("CSRF_INVALID", "CSRF không khớp phiên gốc!", 403);
    const expiresAt = new Date(Math.min(Date.now() + seconds * 1000, decoded.exp! * 1000));
    if (expiresAt.getTime() <= Date.now())
      throw new ActorDelegationError("SESSION_INVALID", "Phiên đã hết hạn!", 401);
    const reference = ACTOR_DELEGATION.referencePrefix + createToken();
    await ActorDelegation.create({
      referenceHash: hashToken(reference),
      issuerKeyBinding: this.issuerKeyBinding(),
      actorId: identity.id,
      binding: {
        id: identity.id,
        email: identity.email,
        isSuperAdmin: identity.isSuperAdmin === true,
        authVersion: decoded.authVersion,
        jti: identity.tokenId,
        exp: decoded.exp,
        ...(decoded.superAdminConfigHash
          ? { superAdminConfigHash: decoded.superAdminConfigHash }
          : {})
      },
      ...scope,
      audiences: [...ACTOR_DELEGATION.audiences],
      expiresAt
    });
    return {
      actorDelegation: reference,
      actorId: identity.id,
      ...scope,
      audiences: [...ACTOR_DELEGATION.audiences],
      expiresAt: formatInstant(expiresAt)
    };
  }

  /** @returns Current actor identity in the exact bound scope. No cookie or client actorId is accepted. */
  static async introspect(
    reference: string,
    scope: DelegationScope & { audience: "retrieval" | "document" }
  ) {
    const grant = await ActorDelegation.findOne({
      referenceHash: hashToken(reference),
      revokedAt: null,
      expiresAt: { $gt: new Date() }
    }).select("+binding +issuerKeyBinding");
    if (!grant || !grant.binding || grant.binding.exp * 1000 <= Date.now()) throw this.invalid();
    if (!grant.issuerKeyBinding || !compareSecret(grant.issuerKeyBinding, this.issuerKeyBinding()))
      throw new ActorDelegationError("ACTOR_SESSION_INVALID", "Cấu hình xác thực gốc đã thay đổi!");
    if (
      String(grant.tenantId) !== scope.tenantId ||
      String(grant.courseId) !== scope.courseId ||
      grant.action !== scope.action ||
      !grant.audiences.includes(scope.audience)
    )
      throw new ActorDelegationError(
        "ACTOR_DELEGATION_SCOPE_MISMATCH",
        "Delegation không thuộc phạm vi yêu cầu!"
      );
    try {
      // Only Auth-owned persisted claims verified at issuance reach getIdentity; never unverified client claims.
      const identity = await AuthService.getIdentity(grant.toObject().binding);
      if (identity.id !== String(grant.actorId)) throw this.invalid();
    } catch (error) {
      if (error instanceof ServiceError && error.status === 401)
        throw new ActorDelegationError(
          "ACTOR_SESSION_INVALID",
          "Danh tính hoặc phiên gốc không còn hiệu lực!"
        );
      throw error;
    }
    // Revoke racing with introspection must not revive the reference after the live identity read.
    if (
      !(await ActorDelegation.exists({
        _id: grant._id,
        revokedAt: null,
        expiresAt: { $gt: new Date() }
      }))
    )
      throw this.invalid();
    return { actorId: String(grant.actorId), ...scope, expiresAt: formatInstant(grant.expiresAt) };
  }

  /** Idempotent revoke by trusted Chat on completion/cancellation; no browser cookie required. */
  static async revoke(reference: string) {
    await ActorDelegation.updateOne(
      { referenceHash: hashToken(reference), revokedAt: null },
      { $set: { revokedAt: new Date() } }
    );
    return { revoked: true };
  }

  private static invalid() {
    return new ActorDelegationError(
      "ACTOR_DELEGATION_INVALID",
      "Delegation đã hết hạn, bị thu hồi hoặc không hợp lệ!"
    );
  }

  private static issuerKeyBinding() {
    return createHmac("sha256", getJwtSecret()).update("actor-delegation-v1").digest("hex");
  }
}
