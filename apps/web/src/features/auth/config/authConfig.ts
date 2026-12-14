/** Activation flag is a rollout switch, never proof of authentication. */
export function readAuthConfig(env: { VITE_REAL_AUTH_ENABLED?: string } = import.meta.env) {
  return { enabled: env.VITE_REAL_AUTH_ENABLED === "true" };
}
