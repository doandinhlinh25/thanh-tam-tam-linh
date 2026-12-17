/** Opt-in rollout only; the server enforces session and resource authorization. */
export const workspaceEnabled = () => import.meta.env.VITE_DOCUMENT_READS_ENABLED === "true";
export const courseDocumentWritesEnabled = () => workspaceEnabled() && import.meta.env.VITE_COURSE_DOCUMENT_WRITES_ENABLED === "true";
