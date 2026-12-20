import type { StorageUsage, TenantSummary } from "../../workspace/api/workspaceApi.types";

const UNITS = ["B", "KB", "MB", "GB", "TB"] as const;
const BINARY_STEP = 1024;
export const STORAGE_WARNING_RATIO = 0.8;

export type StorageQuotaTone = "normal" | "warning" | "critical";

/** Only tenant_owner and tenant_admin are authorized for GET /api/v1/tenants/{tenantId}/storage. */
export function canViewStorageQuota(role: TenantSummary["role"] | undefined): boolean {
  return role === "tenant_owner" || role === "tenant_admin";
}

/**
 * Formats byte counts using binary 1024 units matching backend maxStorageMB (1 MB = 1,048,576 bytes).
 * Handles values > 2 GiB safely using JS safe integers.
 */
export function formatStorageBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  let value = bytes;
  let unitIndex = 0;
  while (value >= BINARY_STEP && unitIndex < UNITS.length - 1) {
    value /= BINARY_STEP;
    unitIndex += 1;
  }
  if (unitIndex === 0) {
    const roundedBytes = Math.round(value);
    return roundedBytes >= BINARY_STEP ? "1 KB" : `${roundedBytes} B`;
  }
  let rounded = Math.round(value * 10) / 10;
  if (rounded >= BINARY_STEP && unitIndex < UNITS.length - 1) {
    rounded = 1;
    unitIndex += 1;
  }
  return `${Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)} ${UNITS[unitIndex]}`;
}

export function getStorageMetrics(usage: StorageUsage): {
  percentDisplay: number;
  percentBar: number;
  tone: StorageQuotaTone;
  isFull: boolean;
} {
  const ratio = usage.allocatedBytes / usage.limitBytes;
  const percentDisplay = Math.round(ratio * 100);
  const percentBar = Math.min(100, Math.max(0, percentDisplay));
  const isFull = !usage.overQuota && usage.remainingBytes === 0;
  const tone: StorageQuotaTone =
    usage.overQuota || usage.remainingBytes === 0
      ? "critical"
      : ratio >= STORAGE_WARNING_RATIO
        ? "warning"
        : "normal";
  return { percentDisplay, percentBar, tone, isFull };
}
