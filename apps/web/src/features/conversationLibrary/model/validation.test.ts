import { describe, expect, it } from "vitest";
import { ApiError } from "../../../shared/api/apiError";
import { WorkspaceError } from "../../workspace/api/workspaceRequest";
import {
  buildPatchPayload,
  classifyConversationError,
  MAX_REVISION,
  MAX_SEARCH_QUERY_LENGTH,
  MAX_TITLE_LENGTH,
  normalizeTenantId,
  sanitizeExportFilename,
  validateConversationId,
  validateConversationTitle,
  validateRevision,
  validateSearchQuery,
} from "./validation";

describe("conversationLibrary validation", () => {
  it("normalizes 24-hex tenant ids and rejects invalid values", () => {
    expect(normalizeTenantId("  6765000000000000000000AB  ")).toBe("6765000000000000000000ab");
    expect(() => normalizeTenantId("not-a-tenant")).toThrow(WorkspaceError);
  });

  it("validates conversation ids strictly", () => {
    expect(validateConversationId("conv_123-ABC")).toBe("conv_123-ABC");
    expect(() => validateConversationId("")).toThrow(WorkspaceError);
    expect(() => validateConversationId("../etc/passwd")).toThrow(WorkspaceError);
    expect(() => validateConversationId("a".repeat(129))).toThrow(WorkspaceError);
  });

  it("validates search query max length", () => {
    expect(validateSearchQuery("  triết học  ")).toEqual({ ok: true, value: "triết học" });
    expect(validateSearchQuery("a".repeat(MAX_SEARCH_QUERY_LENGTH + 1)).ok).toBe(false);
  });

  it("validates conversation title trimming, length, control characters, and no-op edits", () => {
    expect(validateConversationTitle("  Ghi chú mới  ", "Cũ")).toEqual({
      ok: true,
      value: "Ghi chú mới",
    });
    expect(validateConversationTitle("   ").ok).toBe(false);
    expect(validateConversationTitle("x".repeat(MAX_TITLE_LENGTH + 1)).ok).toBe(false);
    expect(validateConversationTitle("Bad\u0007Title").ok).toBe(false);
    expect(validateConversationTitle("Bad\nTitle").ok).toBe(false);
    expect(validateConversationTitle("Bad\u007fTitle").ok).toBe(false);
    expect(validateConversationTitle("  Cùng tên  ", "Cùng tên").ok).toBe(false);
  });

  it("enforces revision bounds 0..9007199254740990", () => {
    expect(validateRevision(0)).toBe(0);
    expect(validateRevision(MAX_REVISION)).toBe(MAX_REVISION);
    expect(() => validateRevision(-1)).toThrow(WorkspaceError);
    expect(() => validateRevision(MAX_REVISION + 1)).toThrow(WorkspaceError);
    expect(() => validateRevision(1.5)).toThrow(WorkspaceError);
  });

  it("builds strict PATCH payload requiring at least one non-null change", () => {
    expect(buildPatchPayload({ revision: 2, title: "  Mới  " })).toEqual({
      revision: 2,
      title: "Mới",
    });
    expect(buildPatchPayload({ revision: 0, pinned: true, archived: false })).toEqual({
      revision: 0,
      pinned: true,
      archived: false,
    });
    expect(() => buildPatchPayload({ revision: 1 })).toThrow(WorkspaceError);
  });

  it("sanitizes export filename and falls back safely", () => {
    expect(
      sanitizeExportFilename('attachment; filename="conversation-conv-1.json"', "conv-1", "json"),
    ).toBe("conversation-conv-1.json");
    expect(
      sanitizeExportFilename('attachment; filename="../../evil.exe"', "conv-1", "json"),
    ).toBe("conversation-conv-1.json");
    expect(
      sanitizeExportFilename(`attachment; filename="${"a".repeat(185)}.json"`, "conv-1", "json"),
    ).toBe("conversation-conv-1.json");
    expect(sanitizeExportFilename(null, "conv-1", "txt")).toBe("conversation-conv-1.txt");
  });

  it("classifies contract error codes accurately", () => {
    expect(classifyConversationError(new ApiError("Expired", "api", 401, "SESSION_INVALID"))).toMatchObject({
      kind: "session-invalid",
      shouldRevalidate: true,
    });
    expect(classifyConversationError(new WorkspaceError("api", 403, "FEATURE_DISABLED")).kind).toBe("feature-disabled");
    expect(classifyConversationError(new WorkspaceError("api", 403, "CSRF_INVALID")).kind).toBe("csrf-invalid");
    expect(classifyConversationError(new WorkspaceError("api", 404, "RESOURCE_NOT_FOUND"))).toMatchObject({
      kind: "not-found",
      shouldRefresh: true,
    });
    expect(classifyConversationError(new WorkspaceError("api", 409, "CONFLICT"))).toMatchObject({
      kind: "conflict",
      shouldRefresh: true,
    });
    expect(classifyConversationError(new WorkspaceError("api", 413, "EXPORT_TOO_LARGE")).kind).toBe("export-too-large");
    expect(classifyConversationError(new WorkspaceError("api", 429, "RATE_LIMITED", 9999999999999))).toMatchObject({
      kind: "rate-limited",
      retryAt: 9999999999999,
    });
    expect(classifyConversationError(new WorkspaceError("api", 504, "DEPENDENCY_TIMEOUT")).kind).toBe("dependency");
    expect(classifyConversationError(new ApiError("Offline", "network")).kind).toBe("network");
    expect(classifyConversationError(new ApiError("Aborted", "aborted")).kind).toBe("aborted");
  });
});
