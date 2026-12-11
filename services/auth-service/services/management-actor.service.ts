import jwt from "jsonwebtoken";
import ManagementActor from "../models/management-actor.model";
import { AuthService } from "./auth.service";
import { getJwtSecret } from "../config/jwt.config";
import { createToken, hashToken, compareSecret } from "../helpers/token.helper";
import { ServiceError } from "../helpers/error.helper";

/** Auth-owned identity proof only. Tenant re-evaluates reporting permissions on every call. */
export class ManagementActorService {
  static async issue(cookie: string, tenantId: string) {
    let binding: jwt.JwtPayload;
    try {
      const decoded = jwt.verify(cookie, getJwtSecret(), { algorithms: ["HS256"] });
      if (typeof decoded === "string") throw new Error();
      binding = decoded;
      await AuthService.getIdentity(binding);
    } catch (error) {
      if (error instanceof jwt.JsonWebTokenError || (error instanceof ServiceError && error.status === 401))
        throw new ServiceError("Phiên không hợp lệ!", 401, "SESSION_INVALID");
      throw error;
    }
    const reference = "ad1_" + createToken();
    const expiresAt = new Date(Math.min(Date.now() + 60000, binding.exp! * 1000));
    await ManagementActor.create({ referenceHash: hashToken(reference), binding, tenantId,
      purpose: "reporting:read", issuerBinding: hashToken(process.env.AUTH_TENANT_TOKEN!), expiresAt });
    return { actorDelegation: reference, expiresAt: expiresAt.toISOString() };
  }

  static async introspect(reference: string, tenantId: string) {
    const grant = await ManagementActor.findOne({ referenceHash: hashToken(reference), tenantId,
      purpose: "reporting:read", revokedAt: null, expiresAt: { $gt: new Date() } }).select("+binding +issuerBinding");
    if (!grant || !compareSecret(grant.issuerBinding, hashToken(process.env.AUTH_TENANT_TOKEN || "")))
      throw new ServiceError("Actor không còn hợp lệ!", 401, "SESSION_INVALID");
    let identity;
    try { identity = await AuthService.getIdentity(grant.binding); }
    catch (error) {
      if (error instanceof ServiceError && error.status === 401)
        throw new ServiceError("Phiên không còn hiệu lực!", 401, "SESSION_INVALID");
      throw error;
    }
    if (!(await ManagementActor.exists({ _id: grant._id, revokedAt: null, expiresAt: { $gt: new Date() } })))
      throw new ServiceError("Actor bị thu hồi!", 401, "SESSION_INVALID");
    return { actorId: identity.id, tenantId, purpose: grant.purpose, expiresAt: grant.expiresAt.toISOString() };
  }

  static async revoke(reference: string) {
    await ManagementActor.updateOne({ referenceHash: hashToken(reference) }, { $set: { revokedAt: new Date() } });
  }
}
