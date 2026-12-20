/// <reference types="vite/client" />
interface ImportMetaEnv {
  readonly VITE_REAL_AUTH_ENABLED?: string;
  readonly VITE_PERSONAL_DOCUMENTS_ENABLED?: string;
  readonly VITE_DOCUMENT_READS_ENABLED?: string;
  readonly VITE_COURSE_DOCUMENT_WRITES_ENABLED?: string;
  readonly VITE_CONVERSATION_LIBRARY_ENABLED?: string;
  readonly VITE_PUBLIC_API_BASE_URL?: string;
}
