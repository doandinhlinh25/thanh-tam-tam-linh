export type ArchivedFilter = "active" | "archived" | "all";
export type PinnedFilter = "all" | "true" | "false";
export type ExportFormat = "json" | "txt";

export interface ConversationSummary {
  conversationId: string;
  courseId: string | null;
  sourceScope: string;
  title: string | null;
  pinned: boolean;
  archived: boolean;
  revision: number;
  createdAt: string;
  updatedAt: string;
  lastMessageAt: string | null;
}

export interface ConversationListPage {
  items: ConversationSummary[];
  nextCursor: string | null;
  order: "pinned_then_created_desc";
}

export interface ConversationListQuery {
  q?: string;
  courseId?: string;
  archived?: ArchivedFilter;
  pinned?: "true" | "false";
  limit?: number;
  cursor?: string;
}

export interface ConversationPatchInput {
  revision: number;
  title?: string;
  pinned?: boolean;
  archived?: boolean;
}

export interface ConversationExportResult {
  blob: Blob;
  filename: string;
  format: ExportFormat;
  contentType: string;
}

export interface ConversationLibraryApi {
  list(
    tenantId: string,
    query?: ConversationListQuery,
    signal?: AbortSignal,
  ): Promise<ConversationListPage>;
  detail(
    tenantId: string,
    conversationId: string,
    signal?: AbortSignal,
  ): Promise<ConversationSummary>;
  patch(
    tenantId: string,
    conversationId: string,
    input: ConversationPatchInput,
    csrfToken: string,
    signal?: AbortSignal,
  ): Promise<ConversationSummary>;
  exportConversation(
    tenantId: string,
    conversationId: string,
    format: ExportFormat,
    signal?: AbortSignal,
  ): Promise<ConversationExportResult>;
  getCooldownUntil(tenantId: string, op: string): number | undefined;
}
