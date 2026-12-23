import { useLayoutEffect, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import type { TenantSummary } from "../api/workspaceApi.types";

export const TENANT_QUERY_KEY = "tenantId";

export function tenantFromSearchParams(params: URLSearchParams): string {
  return params.get(TENANT_QUERY_KEY)?.trim() ?? "";
}

export function pathWithTenant(path: string, tenantId: string): string {
  const url = new URL(path, window.location.origin);
  if (tenantId) url.searchParams.set(TENANT_QUERY_KEY, tenantId);
  return `${url.pathname}${url.search}${url.hash}`;
}

export function useClearTenantOnAccountChange(userId: string | undefined): boolean {
  const [searchParams, setSearchParams] = useSearchParams();
  const lastAuthenticatedUserId = useRef<string | undefined>(undefined);
  const switching = Boolean(
    userId &&
    lastAuthenticatedUserId.current &&
    lastAuthenticatedUserId.current !== userId &&
    tenantFromSearchParams(searchParams),
  );
  useLayoutEffect(() => {
    if (!userId) return;
    const previousUserId = lastAuthenticatedUserId.current;
    lastAuthenticatedUserId.current = userId;
    if (previousUserId && previousUserId !== userId && tenantFromSearchParams(searchParams)) {
      // A tenant chosen by the prior account is navigation context, not portable account state.
      setSearchParams({}, { replace: true });
    }
  }, [userId, searchParams, setSearchParams]);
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
  useLayoutEffect(() => {
    if (!tenants.isSuccess || !list) return;
    if (tenantId && !tenant) {
      onSelect("", true);
      return;
    }
    if (!tenantId && total === 1 && list.length === 1) {
      onSelect(list[0].id, true);
    }
  }, [tenantId, tenant, tenants.isSuccess, total, list, onSelect]);
}
