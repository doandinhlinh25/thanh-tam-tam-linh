import { isAborted, sendHttp, type HttpOptions } from "../../../shared/api/httpTransport";
import {
  array,
  bool,
  count,
  instant,
  invalid,
  nullableInstant,
  object,
  readWorkspaceResponse,
  text,
  WorkspaceError,
} from "../../workspace/api/workspaceRequest";
import {
  buildPatchPayload,
  MAX_CURSOR_LENGTH,
  MAX_REVISION,
  MAX_SEARCH_QUERY_LENGTH,
  normalizeTenantId,
  sanitizeExportFilename,
  validateConversationId,
} from "../model/validation";
import type {
  ConversationLibraryApi,
  ConversationListPage,
  ConversationListQuery,
  ConversationSummary,
  ExportFormat,
} from "./conversationLibraryApi.types";

const COURSE_ID_PATTERN = /^[a-fA-F0-9]{24}$/;

function decodeConversation(raw: unknown): ConversationSummary {
  const item = object(raw);
  const conversationId = validateConversationId(text(item.conversationId));
  let courseId: string | null;
  if (item.courseId === null) {
    courseId = null;
  } else {
    const rawCourseId = text(item.courseId);
    if (!COURSE_ID_PATTERN.test(rawCourseId)) {
      throw invalid();
    }
    courseId = rawCourseId;
  }
  const sourceScope = text(item.sourceScope);
  const title = item.title === null ? null : text(item.title);
  const pinned = bool(item.pinned);
  const archived = bool(item.archived);
  const revision = count(item.revision, 0);
  if (revision > MAX_REVISION) {
    throw invalid();
  }
  const createdAt = instant(item.createdAt);
  const updatedAt = instant(item.updatedAt);
  const lastMessageAt = nullableInstant(item.lastMessageAt);

  return {
    conversationId,
    courseId,
    sourceScope,
    title,
    pinned,
    archived,
    revision,
    createdAt,
    updatedAt,
    lastMessageAt,
  };
}

function decodeListPage(raw: unknown): ConversationListPage {
  const data = object(raw);
  const order = text(data.order);
  if (order !== "pinned_then_created_desc") {
    throw invalid();
  }
  const nextCursor = data.nextCursor === null ? null : text(data.nextCursor);
  if (nextCursor !== null && nextCursor.length > MAX_CURSOR_LENGTH) {
    throw invalid();
  }
  const items = array(data.items, decodeConversation);
  return { items, nextCursor, order };
}

function buildListPath(query: ConversationListQuery = {}): string {
  const params = new URLSearchParams();
  if (query.q !== undefined) {
    const trimmed = query.q.trim();
    if (trimmed.length > MAX_SEARCH_QUERY_LENGTH) {
      throw new WorkspaceError("api", 400, "VALIDATION_FAILED");
    }
    if (trimmed.length > 0) {
      params.set("q", trimmed);
    }
  }
  if (query.courseId !== undefined && query.courseId.trim() !== "") {
    const cid = query.courseId.trim();
    if (!COURSE_ID_PATTERN.test(cid)) {
      throw new WorkspaceError("api", 400, "VALIDATION_FAILED");
    }
    params.set("courseId", cid);
  }
  if (query.archived !== undefined) {
    if (!["active", "archived", "all"].includes(query.archived)) {
      throw invalid();
    }
    params.set("archived", query.archived);
  }
  if (query.pinned !== undefined) {
    if (query.pinned !== "true" && query.pinned !== "false") {
      throw invalid();
    }
    params.set("pinned", query.pinned);
  }
  if (query.limit !== undefined) {
    if (!Number.isSafeInteger(query.limit) || query.limit < 1 || query.limit > 100) {
      throw invalid();
    }
    params.set("limit", String(query.limit));
  }
  if (query.cursor !== undefined && query.cursor.length > 0) {
    if (query.cursor.length > MAX_CURSOR_LENGTH) {
      throw invalid();
    }
    params.set("cursor", query.cursor);
  }
  const qs = params.toString();
  return qs ? `/api/v1/conversation-library?${qs}` : "/api/v1/conversation-library";
}

export function createConversationLibraryApi(options: HttpOptions = {}): ConversationLibraryApi {
  const cooldowns = new Map<string, number>();

  function recordCooldown(tenantId: string, op: string, error: unknown) {
    if (error instanceof WorkspaceError && error.status === 429 && error.retryAt) {
      cooldowns.set(`${tenantId}:${op}`, error.retryAt);
    }
  }

  return {
    getCooldownUntil(tenantId: string, op: string): number | undefined {
      const normalized = normalizeTenantId(tenantId);
      const until = cooldowns.get(`${normalized}:${op}`);
      if (!until || until <= Date.now()) {
        cooldowns.delete(`${normalized}:${op}`);
        return undefined;
      }
      return until;
    },

    async list(tenantId, query = {}, signal) {
      const normalizedTenantId = normalizeTenantId(tenantId);
      const path = buildListPath(query);
      try {
        const response = await sendHttp(
          path,
          {
            method: "GET",
            cache: "no-store",
            signal,
            headers: { "X-Tenant-Id": normalizedTenantId },
          },
          options,
        );
        const data = await readWorkspaceResponse(response, "shared", signal);
        return decodeListPage(data);
      } catch (error) {
        recordCooldown(normalizedTenantId, "list", error);
        throw error;
      }
    },

    async detail(tenantId, conversationId, signal) {
      const normalizedTenantId = normalizeTenantId(tenantId);
      const safeId = validateConversationId(conversationId);
      const path = `/api/v1/conversation-library/${encodeURIComponent(safeId)}`;
      try {
        const response = await sendHttp(
          path,
          {
            method: "GET",
            cache: "no-store",
            signal,
            headers: { "X-Tenant-Id": normalizedTenantId },
          },
          options,
        );
        const data = await readWorkspaceResponse(response, "shared", signal);
        return decodeConversation(data);
      } catch (error) {
        recordCooldown(normalizedTenantId, `detail:${safeId}`, error);
        throw error;
      }
    },

    async patch(tenantId, conversationId, input, csrfToken, signal) {
      const normalizedTenantId = normalizeTenantId(tenantId);
      const safeId = validateConversationId(conversationId);
      if (!csrfToken || !csrfToken.trim() || csrfToken.length > 256 || /[\r\n]/.test(csrfToken)) {
        throw new WorkspaceError("api", 403, "CSRF_INVALID");
      }
      const payload = buildPatchPayload(input);
      const path = `/api/v1/conversation-library/${encodeURIComponent(safeId)}`;
      try {
        const response = await sendHttp(
          path,
          {
            method: "PATCH",
            cache: "no-store",
            signal,
            headers: {
              "Content-Type": "application/json",
              "X-Tenant-Id": normalizedTenantId,
              "X-CSRF-Token": csrfToken,
            },
            body: JSON.stringify(payload),
          },
          options,
        );
        const data = await readWorkspaceResponse(response, "shared", signal);
        return decodeConversation(data);
      } catch (error) {
        recordCooldown(normalizedTenantId, `patch:${safeId}`, error);
        throw error;
      }
    },

    async exportConversation(tenantId, conversationId, format: ExportFormat, signal) {
      const normalizedTenantId = normalizeTenantId(tenantId);
      const safeId = validateConversationId(conversationId);
      if (format !== "json" && format !== "txt") {
        throw invalid();
      }
      const path = `/api/v1/conversation-library/${encodeURIComponent(safeId)}/export?format=${format}`;
      try {
        const response = await sendHttp(
          path,
          {
            method: "GET",
            cache: "no-store",
            signal,
            headers: { "X-Tenant-Id": normalizedTenantId },
          },
          options,
        );
        if (!response.ok) {
          await readWorkspaceResponse(response, "shared", signal);
          throw new WorkspaceError("http", response.status);
        }
        if (response.status !== 200) {
          throw invalid();
        }
        const contentType = (response.headers.get("Content-Type") ?? "").toLowerCase();
        const expectedPrefix = format === "json" ? "application/json" : "text/plain";
        if (!contentType.startsWith(expectedPrefix)) {
          throw invalid();
        }
        let blob: Blob;
        try {
          blob = await response.blob();
        } catch (error) {
          if (isAborted(error, signal)) {
            throw new WorkspaceError("aborted", response.status);
          }
          throw invalid();
        }
        const filename = sanitizeExportFilename(
          response.headers.get("Content-Disposition"),
          safeId,
          format,
        );
        return {
          blob,
          filename,
          format,
          contentType,
        };
      } catch (error) {
        recordCooldown(normalizedTenantId, `export:${safeId}`, error);
        throw error;
      }
    },
  };
}

export const conversationLibraryApi = createConversationLibraryApi();
