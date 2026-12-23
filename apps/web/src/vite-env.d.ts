/// <reference types="vite/client" />
interface ImportMetaEnv {
  readonly VITE_REAL_AUTH_ENABLED?: string;
  readonly VITE_PERSONAL_DOCUMENTS_ENABLED?: string;
  readonly VITE_AI_USAGE_REPORTS_ENABLED?: string;
  readonly VITE_ACTIVITY_AUDIT_ENABLED?: string;
  readonly VITE_DOCUMENT_READS_ENABLED?: string;
  readonly VITE_COURSE_DOCUMENT_WRITES_ENABLED?: string;
  readonly VITE_DOCUMENT_VERSIONS_ENABLED?: string;
  readonly VITE_STORAGE_QUOTA_ENABLED?: string;
  readonly VITE_NOTIFICATIONS_ENABLED?: string;
  readonly VITE_CONVERSATION_LIBRARY_ENABLED?: string;
  readonly VITE_COURSE_CHAT_ENABLED?: string;
  readonly VITE_TENANT_MANAGEMENT_ENABLED?: string;
  readonly VITE_COURSE_DOCUMENT_DELETION_ENABLED?: string;
  readonly VITE_PUBLIC_API_BASE_URL?: string;
}
