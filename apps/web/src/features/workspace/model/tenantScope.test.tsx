import { screen, waitFor } from "@testing-library/react";
import { Link, useLocation } from "react-router-dom";
import { expect, it } from "vitest";
import { renderApp } from "../../../test/renderApp";
import { rememberTenant, useSelectedTenant, useSyncTenantParam } from "./tenantScope";
import type { TenantSummary } from "../api/workspaceApi.types";

function Probe() {
  const tenantId = useSelectedTenant();
  const location = useLocation();
  return <><output aria-label="tenant">{tenantId}</output><output aria-label="address">{location.pathname}{location.search}</output>
    <Link to="/b?tenantId=second&upload=1">other</Link></>;
}
const shown = (label: string) => screen.getByLabelText(label).textContent;

it("takes the tenant from a link and leaves the rest of the address alone", async () => {
  const { user } = renderApp(<Probe />, "/a?tenantId=first");
  await waitFor(() => expect(shown("address")).toBe("/a"));
  expect(shown("tenant")).toBe("first");
  await user.click(screen.getByRole("link", { name: "other" }));
  await waitFor(() => expect(shown("address")).toBe("/b?upload=1"));
  expect(shown("tenant")).toBe("second");
});

it("remembers the tenant for this tab after the page is reloaded", () => {
  rememberTenant("first");
  const { unmount } = renderApp(<Probe />, "/a");
  unmount();
  renderApp(<Probe />, "/a");
  expect(shown("tenant")).toBe("first");
});

// The list is already loaded, as it is when a notification link is clicked inside the workspace.
const only = { id: "mine" } as TenantSummary;
const loaded = { isSuccess: true, data: { tenants: [only], pagination: { total: 1 } } };
function Workspace() {
  const tenantId = useSelectedTenant();
  useSyncTenantParam(tenantId, loaded.data.tenants.find(item => item.id === tenantId), loaded, rememberTenant);
  return <><output aria-label="tenant">{tenantId}</output><Link to="/a?tenantId=gone">stale link</Link></>;
}

it("does not keep an unavailable tenant from a link clicked while the workspace is open", async () => {
  const { user } = renderApp(<Workspace />, "/a");
  await waitFor(() => expect(shown("tenant")).toBe("mine"));
  await user.click(screen.getByRole("link", { name: "stale link" }));
  await waitFor(() => expect(shown("tenant")).toBe("mine"));
  expect(window.sessionStorage.getItem("eduassist.tenant")).toBe("mine");
});
