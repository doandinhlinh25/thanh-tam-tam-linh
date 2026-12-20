/** Opt-in rollout only; the server enforces session and resource authorization. */
export const workspaceEnabled = () => import.meta.env.VITE_DOCUMENT_READS_ENABLED === "true";
export const personalPath = "/workspace/personal-documents";
export const personalEnabled = () => import.meta.env.VITE_REAL_AUTH_ENABLED === "true" &&
  import.meta.env.VITE_PERSONAL_DOCUMENTS_ENABLED === "true";
export const activityAuditPath = "/workspace/activity";
export const activityAuditEnabled = () => import.meta.env.VITE_REAL_AUTH_ENABLED === "true" &&
  import.meta.env.VITE_ACTIVITY_AUDIT_ENABLED === "true";
