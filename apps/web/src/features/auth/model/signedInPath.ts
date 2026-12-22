import { routes } from "../../../app/routes";
import { workspaceEnabled } from "../../workspace/config/workspaceConfig";

/** Workspace picks the organization and opens the dashboard (documents for students). */
export const signedInPath = () => (workspaceEnabled() ? "/workspace" : routes.account);
