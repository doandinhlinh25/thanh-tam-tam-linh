/** Management issuer and reporting consumers must not share the same secret. */
export function validateManagementActorConfig() {
  if (process.env.MANAGEMENT_ACTOR_ENABLED !== "true") return;
  const keys = [process.env.AUTH_TENANT_TOKEN, process.env.CHAT_REPORTING_TOKEN, process.env.DOCUMENT_REPORTING_TOKEN];
  if (keys.some((key) => !key || key.length < 32) || new Set(keys).size !== keys.length)
    throw new Error("Management actor requires distinct, configured issuer/consumer credentials");
}
