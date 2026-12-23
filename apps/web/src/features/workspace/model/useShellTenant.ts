import { useQuery } from "@tanstack/react-query";
import { workspaceApi } from "../api/workspaceApi";
import { readOptions } from "./readQueries";

/** Organization shown by the sidebar on screens that do not select one themselves. */
export function useShellTenant(userId: string | undefined, tenantId: string) {
  const tenants = useQuery({
    ...readOptions,
    enabled: Boolean(userId),
    queryKey: ["account", userId ?? "anonymous", "tenants"],
    queryFn: ({ signal }) => workspaceApi.tenants(1, signal),
  });
  const list = tenants.data?.tenants;
  const tenant = tenantId
    ? list?.find(item => item.id === tenantId)
    : tenants.data?.pagination.total === 1 ? list?.[0] : undefined;
  // Several organizations and none picked: offer the widest menu; each page still checks its own tenant role.
  const roles = tenant ? [tenant.role] : tenantId ? [] : list?.map(item => item.role) ?? [];
  const navRole = (["tenant_owner", "tenant_admin", "lecturer", "student"] as const).find(role => roles.includes(role));
  return { tenant, navRole };
}
