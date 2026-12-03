import { success } from "@saas/common";
import { Request, Response } from "express";
import { ACTOR_DELEGATION } from "../../configs/actor-delegation.config";
import { ActorDelegationService } from "../../services/actor-delegation.service";

/** Reusable current authorization check for Retrieval and Document, without browser cookies. */
export const authorizeDelegatedCourse = async (req: Request, res: Response) => {
  res.json(
    success(
      await ActorDelegationService.authorize(
        req.get(ACTOR_DELEGATION.referenceHeader)!,
        req.body,
        res.locals.delegationAudience
      )
    )
  );
};
