import { describe, expect, it } from "vitest";
import { WorkspaceError } from "../../workspace/api/workspaceRequest";
import { describeChatError, formatWait } from "./chatErrors";

describe("describeChatError", () => {
  it("names who ran out for the Tenant v1 daily quotas and keeps Retry-After", () => {
    const retryAt = Date.now() + 3_600_000;
    expect(describeChatError(new WorkspaceError("api", 429, "CHAT_USER_QUOTA_EXCEEDED", retryAt))).toMatchObject({ message: expect.stringContaining("Bạn đã dùng hết lượt hỏi hôm nay"), retryAt });
    expect(describeChatError(new WorkspaceError("api", 429, "CHAT_QUOTA_EXCEEDED", retryAt))).toMatchObject({ message: expect.stringContaining("Tổ chức đã dùng hết lượt hỏi"), retryAt });
    expect(describeChatError(new WorkspaceError("http", 429)).message).toContain("hỏi quá nhanh");
  });
});

describe("formatWait", () => {
  it("reads naturally from seconds to hours", () => {
    expect(formatWait(42)).toBe("42 giây");
    expect(formatWait(61)).toBe("2 phút");
    expect(formatWait(3 * 3600 + 5 * 60)).toBe("3 giờ 05 phút");
  });
});
