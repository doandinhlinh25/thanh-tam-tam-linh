/** Cookie-free actor authorization contract; match Auth and OpenAPI exactly. */
export const ACTOR_DELEGATION = {
  path: "/internal/authorization/actor-delegation",
  authPath: "/internal/actor-delegations/introspect",
  referenceHeader: "x-actor-delegation",
  referencePattern: /^ad1_[A-Za-z0-9_-]{43}$/,
  action: "chat:ask",
  timeoutMs: 3000,
  deniedCodes: [
    "ACTOR_DELEGATION_INVALID",
    "ACTOR_SESSION_INVALID",
    "ACTOR_DELEGATION_SCOPE_MISMATCH"
  ]
} as const;

/** Audience is derived only from the verified service credential, never request data. */
export type DelegationAudience = "retrieval" | "document";
