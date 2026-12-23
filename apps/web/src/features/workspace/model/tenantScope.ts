import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { useSearchParams } from "react-router-dom";
import type { TenantSummary } from "../api/workspaceApi.types";

export const TENANT_QUERY_KEY = "tenantId";

export function tenantFromSearchParams(params: URLSearchParams): string {
  return params.get(TENANT_QUERY_KEY)?.trim() ?? "";
}

/** A link that carries the organisation along, for a jump to another one. The page drops it at once. */
export function pathWithTenant(path: string, tenantId: string): string {
  const url = new URL(path, window.location.origin);
  if (tenantId) url.searchParams.set(TENANT_QUERY_KEY, tenantId);
  return `${url.pathname}${url.search}${url.hash}`;
}

// The organisation in use belongs to this browser tab, not to the address bar.
const STORAGE_KEY = "eduassist.tenant";
const listeners = new Set<() => void>();
let fallback = "";

const readTenant = () => {
  try { return window.sessionStorage.getItem(STORAGE_KEY) ?? ""; } catch { return fallback; }
};
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

export function rememberTenant(tenantId: string): void {
  fallback = tenantId;
  try {
    if (tenantId) window.sessionStorage.setItem(STORAGE_KEY, tenantId);
    else window.sessionStorage.removeItem(STORAGE_KEY);
  } catch { /* Storage can be blocked; the value above still serves this page load. */ }
  listeners.forEach(listener => listener());
}

/** The selected organisation. `?tenantId=` from a link is taken over and removed from the address. */
export function useSelectedTenant(): string {
  const [searchParams, setSearchParams] = useSearchParams();
  const stored = useSyncExternalStore(subscribe, readTenant);
  const incoming = tenantFromSearchParams(searchParams);
  useEffect(() => {
    if (!searchParams.has(TENANT_QUERY_KEY)) return;
    if (incoming) rememberTenant(incoming);
    const next = new URLSearchParams(searchParams);
    next.delete(TENANT_QUERY_KEY);
    setSearchParams(next, { replace: true });
  }, [incoming, searchParams, setSearchParams]);
  return incoming || stored;
}

export function useClearTenantOnAccountChange(userId: string | undefined): boolean {
  const tenantId = useSelectedTenant();
  const lastAuthenticatedUserId = useRef<string | undefined>(undefined);
  const switching = Boolean(
    userId &&
    lastAuthenticatedUserId.current &&
    lastAuthenticatedUserId.current !== userId &&
    tenantId,
  );
  useLayoutEffect(() => {
    if (!userId) return;
    const previousUserId = lastAuthenticatedUserId.current;
    lastAuthenticatedUserId.current = userId;
    // A tenant chosen by the prior account is navigation context, not portable account state.
    if (previousUserId && previousUserId !== userId) rememberTenant("");
  }, [userId]);
  return switching;
}

export function useSyncTenantParam(
  tenantId: string,
  tenant: TenantSummary | undefined,
  tenants: { isSuccess: boolean; data?: { tenants: TenantSummary[]; pagination: { total: number } } },
  onSelect: (id: string, replace?: boolean) => void,
): void {
  const total = tenants.data?.pagination.total;
  const list = tenants.data?.tenants;
  // A tenant from a link is judged only once it has been taken over, or it would be stored unchecked.
  const [searchParams] = useSearchParams();
  const linked = searchParams.has(TENANT_QUERY_KEY);
  useLayoutEffect(() => {
    if (linked || !tenants.isSuccess || !list) return;
    if (tenantId && !tenant) {
      onSelect("", true);
      return;
    }
    if (!tenantId && total === 1 && list.length === 1) {
      onSelect(list[0].id, true);
    }
  }, [linked, tenantId, tenant, tenants.isSuccess, total, list, onSelect]);
}
