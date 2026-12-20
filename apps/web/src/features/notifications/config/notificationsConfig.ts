import { readAuthConfig } from "../../auth/config/authConfig";

const enabledFlag = (value: unknown) =>
  typeof value === "string" && value.trim().toLowerCase() === "true";

/** Opt-in flag for live /api/v1/notifications; requires real auth and stays off by default. */
export const notificationsEnabled = (
  env: Record<string, unknown> = import.meta.env,
) => readAuthConfig(env).enabled && enabledFlag(env.VITE_NOTIFICATIONS_ENABLED);
