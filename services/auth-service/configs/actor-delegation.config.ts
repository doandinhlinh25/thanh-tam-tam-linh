/** Actor delegation wire constants owned by Auth; align with actor-delegation.v1.yaml. */
export const ACTOR_DELEGATION = {
  prefix: "/internal/actor-delegations",
  referenceHeader: "x-actor-delegation",
  referencePrefix: "ad1_",
  referencePattern: /^ad1_[A-Za-z0-9_-]{43}$/,
  action: "chat:ask",
  audiences: ["retrieval", "document"] as const,
  defaultTtlSeconds: 60,
  minTtlSeconds: 5,
  maxTtlSeconds: 120
} as const;
