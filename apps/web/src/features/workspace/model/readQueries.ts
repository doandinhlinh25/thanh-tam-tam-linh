import { useEffect, useState } from "react";
import type { Scope } from "../api/workspaceApi.types";

export const workspaceKey = (scope: Scope, resource: string, params?: unknown) =>
  ["workspace", scope.userId, scope.tenantId, scope.courseId ?? "all", resource, params] as const;
export const readOptions = { retry: false, gcTime: 0, staleTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false } as const;

export function usePageVisible() {
  const [visible, setVisible] = useState(() => document.visibilityState !== "hidden");
  useEffect(() => {
    const update = () => setVisible(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);
  return visible;
}
export const isProcessing = (status: string) => status === "pending" || status === "processing";

export function formatInstant(value: string | null) {
  return value === null ? "Chưa có dữ liệu" : new Date(value).toLocaleString("vi-VN");
}
export function formatBytes(value: number) {
  return value < 1024 ? `${value} B` : value < 1024 ** 2 ? `${(value / 1024).toFixed(1)} KB` : `${(value / 1024 ** 2).toFixed(1)} MB`;
}
