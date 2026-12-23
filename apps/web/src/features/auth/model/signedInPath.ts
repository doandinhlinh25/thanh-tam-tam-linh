import { routes } from "../../../app/routes";
import { tenantManagementEnabled, workspaceEnabled } from "../../workspace/config/workspaceConfig";
import { invitationPath, pendingInvitation } from "../../management/model/invitationToken";

/** Workspace picks the organization and opens the dashboard (documents for students). */
export const signedInPath = () => {
  if (tenantManagementEnabled() && pendingInvitation()) return invitationPath;
  return workspaceEnabled() ? "/workspace" : routes.account;
};
