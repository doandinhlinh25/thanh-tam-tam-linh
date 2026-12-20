/** Opt-in rollout only; the server enforces session, role, and course authorization. */
export const evaluationManagementEnabled = () =>
  import.meta.env.VITE_REAL_AUTH_ENABLED === "true" &&
  import.meta.env.VITE_EVALUATION_MANAGEMENT_ENABLED === "true";
