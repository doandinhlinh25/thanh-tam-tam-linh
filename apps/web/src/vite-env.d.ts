/// <reference types="vite/client" />
interface ImportMetaEnv {
  readonly VITE_REAL_AUTH_ENABLED?: string;
  readonly VITE_PERSONAL_DOCUMENTS_ENABLED?: string;
  readonly VITE_AI_USAGE_REPORTS_ENABLED?: string;
  readonly VITE_DOCUMENT_READS_ENABLED?: string;
  readonly VITE_PUBLIC_API_BASE_URL?: string;
}
