import { describe, expect, it } from "vitest";
import { ApiError } from "../../../shared/api/apiError";
import { WorkspaceError } from "../../workspace/api/workspaceApi";
import { storageUsage, storageUsageEmpty, storageUsageLarge3Gb, storageUsageOverQuota, storageUsageWarning } from "../../../test/workspaceFixtures";
import { canViewStorageQuota, formatStorageBytes, getStorageMetrics } from "./storageFormatting";
import { describeStorageReadError, describeStorageUploadError, isStorageQuotaErrorCode } from "./storageQuotaErrors";

describe("storageFormatting", () => {
  it("formats binary byte units including 0 B, exact MiB, fractional MiB, and >2 GiB", () => {
    expect(formatStorageBytes(0)).toBe("0 B");
    expect(formatStorageBytes(-10)).toBe("0 B");
    expect(formatStorageBytes(512)).toBe("512 B");
    expect(formatStorageBytes(1536)).toBe("1.5 KB");
    expect(formatStorageBytes(1_048_575)).toBe("1 MB");
    expect(formatStorageBytes(10 * 1024 * 1024)).toBe("10 MB");
    expect(formatStorageBytes(524_288_000)).toBe("500 MB");
    expect(formatStorageBytes(3_221_225_472)).toBe("3 GB");
    expect(formatStorageBytes(1_610_612_736)).toBe("1.5 GB");
  });

  it("restricts storage quota visibility to tenant_owner and tenant_admin", () => {
    expect(canViewStorageQuota("tenant_owner")).toBe(true);
    expect(canViewStorageQuota("tenant_admin")).toBe(true);
    expect(canViewStorageQuota("lecturer")).toBe(false);
    expect(canViewStorageQuota("student")).toBe(false);
    expect(canViewStorageQuota(undefined)).toBe(false);
  });

  it("computes normal, warning (>=80%), full, and over-quota tones with clamped bar width", () => {
    expect(getStorageMetrics(storageUsageEmpty)).toEqual({ percentDisplay: 0, percentBar: 0, tone: "normal", isFull: false });
    expect(getStorageMetrics(storageUsage)).toEqual({ percentDisplay: 2, percentBar: 2, tone: "normal", isFull: false });
    expect(getStorageMetrics(storageUsageWarning)).toEqual({ percentDisplay: 84, percentBar: 84, tone: "warning", isFull: false });
    expect(getStorageMetrics(storageUsageLarge3Gb)).toEqual({ percentDisplay: 60, percentBar: 60, tone: "normal", isFull: false });
    expect(getStorageMetrics(storageUsageOverQuota)).toEqual({ percentDisplay: 120, percentBar: 100, tone: "critical", isFull: false });
    const fullUsage = { ...storageUsage, usedBytes: storageUsage.limitBytes, reservedBytes: 0, allocatedBytes: storageUsage.limitBytes, remainingBytes: 0, overQuota: false };
    expect(getStorageMetrics(fullUsage)).toEqual({ percentDisplay: 100, percentBar: 100, tone: "critical", isFull: true });
  });
});

describe("describeStorageUploadError", () => {
  it("maps 409 STORAGE_QUOTA_EXCEEDED with clear Vietnamese copy and rotateKey=true", () => {
    const result = describeStorageUploadError(new WorkspaceError("api", 409, "STORAGE_QUOTA_EXCEEDED"));
    expect(result).toMatchObject({
      code: "STORAGE_QUOTA_EXCEEDED",
      rotateKey: true,
      retryable: false,
      preserveSession: true,
    });
    expect(result?.message).toContain("hạn mức dung lượng");
  });

  it("maps 409 STORAGE_RESERVATION_CONFLICT with rotateKey=true and retryable=true", () => {
    const result = describeStorageUploadError(new ApiError("conflict", "api", 409, "STORAGE_RESERVATION_CONFLICT"));
    expect(result).toMatchObject({
      code: "STORAGE_RESERVATION_CONFLICT",
      rotateKey: true,
      retryable: true,
      preserveSession: true,
    });
  });

  it.each([
    "STORAGE_ACCOUNT_NOT_READY",
    "STORAGE_POLICY_UNAVAILABLE",
    "STORAGE_ACCOUNT_UNAVAILABLE",
  ] as const)("maps 503 %s preserving Idempotency-Key (rotateKey=false) and retryAt", (code) => {
    const retryAt = Date.now() + 15_000;
    const result = describeStorageUploadError(new WorkspaceError("api", 503, code, retryAt));
    expect(result).toMatchObject({
      code,
      rotateKey: false,
      retryable: true,
      preserveSession: true,
      retryAt,
    });
  });

  it("extracts retryAt from non-WorkspaceError ApiError subclasses", () => {
    class CustomUploadError extends ApiError {
      constructor(readonly retryAt: number) {
        super("unavailable", "api", 503, "STORAGE_POLICY_UNAVAILABLE");
      }
    }
    const retryAt = Date.now() + 20_000;
    expect(describeStorageUploadError(new CustomUploadError(retryAt))).toMatchObject({
      code: "STORAGE_POLICY_UNAVAILABLE",
      rotateKey: false,
      retryAt,
    });
  });

  it("returns null for non-storage errors so existing upload mappers fall through cleanly", () => {
    expect(isStorageQuotaErrorCode("DOCUMENT_FILE_TOO_LARGE")).toBe(false);
    expect(describeStorageUploadError(new WorkspaceError("api", 413, "DOCUMENT_FILE_TOO_LARGE"))).toBeNull();
    expect(describeStorageUploadError(new WorkspaceError("api", 403, "ACCESS_DENIED"))).toBeNull();
    expect(describeStorageUploadError(new Error("generic"))).toBeNull();
  });
});

describe("describeStorageReadError", () => {
  it("distinguishes 401 SESSION_INVALID, 403 FEATURE_DISABLED, 403 ACCESS_DENIED, and 503 STORAGE_*", () => {
    expect(describeStorageReadError(new WorkspaceError("api", 401, "SESSION_INVALID"))).toMatchObject({ kind: "expired", retryable: false });
    expect(describeStorageReadError(new WorkspaceError("api", 403, "FEATURE_DISABLED"))).toMatchObject({ kind: "feature-disabled", retryable: false });
    expect(describeStorageReadError(new WorkspaceError("api", 403, "ACCESS_DENIED"))).toMatchObject({ kind: "access-denied", retryable: false });
    expect(describeStorageReadError(new WorkspaceError("api", 503, "STORAGE_ACCOUNT_NOT_READY"))).toMatchObject({ kind: "unavailable", retryable: true });
    expect(describeStorageReadError(new WorkspaceError("api", 503, "STORAGE_POLICY_UNAVAILABLE"))).toMatchObject({ kind: "unavailable", retryable: true });
    expect(describeStorageReadError(new WorkspaceError("invalid-response"))).toMatchObject({ kind: "error", retryable: true });
    expect(describeStorageReadError(new WorkspaceError("network"))).toMatchObject({ kind: "error", retryable: true });
  });
});
