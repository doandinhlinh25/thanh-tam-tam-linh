/** Opt-in rollout only; the server enforces session and resource authorization. */
export const workspaceEnabled = () => import.meta.env.VITE_DOCUMENT_READS_ENABLED === "true";

/** Opt-in rollout for tenant storage quota card (requires live auth and workspace reads). */
export const storageQuotaEnabled = () =>
  import.meta.env.VITE_REAL_AUTH_ENABLED === "true" &&
  workspaceEnabled() &&
  import.meta.env.VITE_STORAGE_QUOTA_ENABLED === "true";
