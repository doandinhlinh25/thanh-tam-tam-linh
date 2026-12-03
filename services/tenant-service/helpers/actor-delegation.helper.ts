import { failure } from "@saas/common";
import { Request, Response, NextFunction } from "express";
import { ActorDelegationError } from "../exceptions/actor-delegation.exception";
import { compareSecret } from "./token.helper";

/** Independent consumer credentials; Chat/Auth credentials never act as Retrieval or Document. */
export const verifyDelegationConsumer = (req: Request, res: Response, next: NextFunction) => {
  const bearer = req.get("authorization") || "";
  const names = [
    "RETRIEVAL_SERVICE_TOKEN",
    "DOCUMENT_SERVICE_TOKEN",
    "CHAT_SERVICE_TOKEN",
    "AUTH_TENANT_TOKEN"
  ];
  const secrets = names.map((name) => process.env[name]);
  if (
    process.env.ACTOR_DELEGATION_ENABLED !== "true" ||
    secrets.some((secret) => !secret || secret.length < 32) ||
    new Set(secrets).size !== names.length
  ) {
    return next(
      new ActorDelegationError(
        "ACTOR_DELEGATION_UNAVAILABLE",
        "Actor Delegation chưa sẵn sàng!",
        503
      )
    );
  }
  if (compareSecret(bearer, "Bearer " + secrets[0])) res.locals.delegationAudience = "retrieval";
  else if (compareSecret(bearer, "Bearer " + secrets[1]))
    res.locals.delegationAudience = "document";
  else
    return next(
      new ActorDelegationError(
        "SERVICE_CREDENTIAL_INVALID",
        "Service credential không hợp lệ!",
        401
      )
    );
  next();
};

/** Shared new-route failure envelope, preserving legacy middleware behavior. */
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
          : "Không thể kiểm tra quyền Actor Delegation!",
      fieldErrors: error instanceof ActorDelegationError ? error.fieldErrors : {}
    })
  );
};
