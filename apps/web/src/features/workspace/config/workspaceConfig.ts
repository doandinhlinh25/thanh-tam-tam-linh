/** Opt-in rollout only; the server enforces session and resource authorization. */
export const workspaceEnabled = () => import.meta.env.VITE_DOCUMENT_READS_ENABLED === "true";
export const courseDocumentWritesEnabled = () => workspaceEnabled() && import.meta.env.VITE_COURSE_DOCUMENT_WRITES_ENABLED === "true";
export const personalPath = "/workspace/personal-documents";
export const personalEnabled = () => import.meta.env.VITE_REAL_AUTH_ENABLED === "true" &&
  import.meta.env.VITE_PERSONAL_DOCUMENTS_ENABLED === "true";
export const conversationLibraryPath = "/workspace/conversations";
export const conversationLibraryEnabled = () => import.meta.env.VITE_REAL_AUTH_ENABLED === "true" &&
  import.meta.env.VITE_CONVERSATION_LIBRARY_ENABLED === "true";
