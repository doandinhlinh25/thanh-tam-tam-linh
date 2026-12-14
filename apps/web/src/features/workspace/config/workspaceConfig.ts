/** Opt-in rollout only; the server enforces session and resource authorization. */
export const workspaceEnabled = () => import.meta.env.VITE_DOCUMENT_READS_ENABLED === "true";
