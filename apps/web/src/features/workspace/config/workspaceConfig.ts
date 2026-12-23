/** Opt-in rollout only; the server enforces session and resource authorization. */
export const workspaceEnabled = () => import.meta.env.VITE_DOCUMENT_READS_ENABLED === "true";
export const courseDocumentWritesEnabled = () => workspaceEnabled() && import.meta.env.VITE_COURSE_DOCUMENT_WRITES_ENABLED === "true";
/** Course document deletion; Document needs DOCUMENT_COURSE_DELETION_ENABLED and its operations migration. */
export const courseDocumentDeletionEnabled = () => courseDocumentWritesEnabled() &&
  import.meta.env.VITE_COURSE_DOCUMENT_DELETION_ENABLED === "true";
export const documentVersionsEnabled = () =>
  workspaceEnabled() && import.meta.env.VITE_DOCUMENT_VERSIONS_ENABLED === "true";
export const personalPath = "/workspace/personal-documents";
export const personalEnabled = () => import.meta.env.VITE_REAL_AUTH_ENABLED === "true" &&
  import.meta.env.VITE_PERSONAL_DOCUMENTS_ENABLED === "true";
/** Opt-in rollout for tenant storage quota card (requires live auth and workspace reads). */
export const storageQuotaEnabled = () =>
  import.meta.env.VITE_REAL_AUTH_ENABLED === "true" &&
  workspaceEnabled() &&
  import.meta.env.VITE_STORAGE_QUOTA_ENABLED === "true";

export const aiUsagePath = "/workspace/ai-usage";
export const aiUsageEnabled = () => import.meta.env.VITE_REAL_AUTH_ENABLED === "true" &&
  import.meta.env.VITE_AI_USAGE_REPORTS_ENABLED === "true";

export const activityAuditPath = "/workspace/activity";
export const activityAuditEnabled = () => import.meta.env.VITE_REAL_AUTH_ENABLED === "true" &&
  import.meta.env.VITE_ACTIVITY_AUDIT_ENABLED === "true";

export const conversationLibraryPath = "/workspace/conversations";
export const conversationLibraryEnabled = () => import.meta.env.VITE_REAL_AUTH_ENABLED === "true" &&
  import.meta.env.VITE_CONVERSATION_LIBRARY_ENABLED === "true";

/** Course Q&A over official course materials (Chat course_only via Kong). */
export const courseChatPath = "/workspace/assistant";
export const courseChatEnabled = () => import.meta.env.VITE_REAL_AUTH_ENABLED === "true" &&
  import.meta.env.VITE_COURSE_CHAT_ENABLED === "true";

export const membersPath = "/workspace/members";
export const coursesPath = "/workspace/courses";
export const organizationPath = "/workspace/organization";
/** Every organisation on the system; platform administrators only. */
export const platformPath = "/workspace/platform";
/** Members, invitations, courses and organisation settings; needs the Kong management routes (#107). */
export const tenantManagementEnabled = () => workspaceEnabled() && import.meta.env.VITE_REAL_AUTH_ENABLED === "true" &&
  import.meta.env.VITE_TENANT_MANAGEMENT_ENABLED === "true";
