import { failure } from "@saas/common";
import { Request, Response, NextFunction } from "express";
import { ActorDelegationError } from "../exceptions/actor-delegation.exception";
import { compareSecret } from "./token.helper";

/** Only the configured caller may cross this boundary; never accept a browser credential instead. */
export const verifyDelegationService =
  (name: "CHAT_SERVICE_TOKEN" | "AUTH_TENANT_TOKEN") =>
  (req: Request, _res: Response, next: NextFunction) => {
    const secret = process.env[name];
    if (
      !secret ||
      secret.length < 32 ||
      !compareSecret(req.get("authorization") || "", "Bearer " + secret)
    ) {
      return next(
        new ActorDelegationError(
          "SERVICE_CREDENTIAL_INVALID",
          "Service credential không hợp lệ!",
          401
        )
      );
    }
    if (
      process.env.ACTOR_DELEGATION_ENABLED !== "true" ||
      !process.env.CHAT_SERVICE_TOKEN ||
      process.env.CHAT_SERVICE_TOKEN.length < 32 ||
      !process.env.AUTH_TENANT_TOKEN ||
      process.env.AUTH_TENANT_TOKEN.length < 32 ||
      compareSecret(process.env.CHAT_SERVICE_TOKEN, process.env.AUTH_TENANT_TOKEN)
    ) {
      return next(
        new ActorDelegationError(
          "ACTOR_DELEGATION_UNAVAILABLE",
          "Actor Delegation chưa sẵn sàng!",
          503
        )
      );
    }
    next();
  };

/** Keep new internal failures in the shared envelope; never expose Mongo/JWT/secret diagnostics. */
export const delegationErrorResponse = (
  error: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
) => {
  const type = (error as { type?: string })?.type;
  const status =
    error instanceof ActorDelegationError
      ? error.status
      : type === "entity.parse.failed"
        ? 400
        : type === "entity.too.large"
          ? 413
          : 500;
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.status(status).json(
    failure({
      errorCode:
        error instanceof ActorDelegationError
          ? error.errorCode
          : status === 400
            ? "VALIDATION_FAILED"
            : status === 413
              ? "PAYLOAD_TOO_LARGE"
              : "INTERNAL_ERROR",
      errorMessage:
        error instanceof ActorDelegationError
          ? error.message
          : "Không thể xử lý yêu cầu Actor Delegation!",
      fieldErrors: error instanceof ActorDelegationError ? error.fieldErrors : {}
    })
  );
};
