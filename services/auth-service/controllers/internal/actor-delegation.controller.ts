import { success } from "@saas/common";
import { Request, Response } from "express";
import { ActorDelegationService } from "../../services/actor-delegation.service";
import { ACTOR_DELEGATION } from "../../configs/actor-delegation.config";

/** Issue identity proof after trusted Chat credential and original session/CSRF verification. */
export const issueDelegation = async (req: Request, res: Response) => {
  res
    .status(201)
    .json(
      success(
        await ActorDelegationService.issue(
          req.cookies?.tokenAdmin,
          req.get("x-csrf-token"),
          req.body
        )
      )
    );
};
/** Revalidate proof using only a Tenant service credential and reference. */
export const introspectDelegation = async (req: Request, res: Response) => {
  res.json(
    success(
      await ActorDelegationService.introspect(req.get(ACTOR_DELEGATION.referenceHeader)!, req.body)
    )
  );
};
/** Revoke on workflow completion, cancellation or explicit invalidation. */
export const revokeDelegation = async (req: Request, res: Response) => {
  res.json(
    success(await ActorDelegationService.revoke(req.get(ACTOR_DELEGATION.referenceHeader)!))
  );
};
