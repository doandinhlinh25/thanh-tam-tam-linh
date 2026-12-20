/** Opt-in rollout only; the server enforces session and resource authorization. */
export const workspaceEnabled = () => import.meta.env.VITE_DOCUMENT_READS_ENABLED === "true";
export const personalPath = "/workspace/personal-documents";
export const personalEnabled = () => import.meta.env.VITE_REAL_AUTH_ENABLED === "true" &&
  import.meta.env.VITE_PERSONAL_DOCUMENTS_ENABLED === "true";
export const aiUsagePath = "/workspace/ai-usage";
export const aiUsageEnabled = () => import.meta.env.VITE_REAL_AUTH_ENABLED === "true" &&
  import.meta.env.VITE_AI_USAGE_REPORTS_ENABLED === "true";
