import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const policy = {
  frontend: [/^apps\/web\//],
  auth: [/^services\/auth-service\//, /^infrastructure\/local-auth\//, /^test\/(auth|actor-delegation)/],
  tenant: [/^services\/tenant-service\//, /^test\/tenant-course/],
  document: [/^services\/document-service\//],
  extraction: [/extraction|ingestion/i],
  chat_rag: [/^services\/(chat|retrieval)-service\//],
  notification: [/notification/i],
  gateway_opa: [/^infrastructure\/gateway\//, /gateway.*(test|config)/i],
  contracts: [/^contracts\//],
  infrastructure: [/^infrastructure\//, /^scripts\/sandbox/],
  ci_governance: [/^\.github\//, /^test\/ci-/],
  documentation: [/^docs\//, /(^|\/)README\.md$/i],
};

/**
 * Classify repository-relative changed paths by CI area.
 * @param {string[]} paths Repository-relative paths.
 * @returns {{path: string, categories: string[]}[]} Classified paths.
 */
export function classify(paths) {
  return paths.map((path) => {
    if (!path || path.startsWith("/") || path.includes("\\") || path.split("/").some((part) => !part || part === ".." || part === "."))
      throw new Error(`Invalid changed path: ${path}`);
    const categories = Object.entries(policy).filter(([, patterns]) => patterns.some((pattern) => pattern.test(path))).map(([name]) => name);
    return { path, categories: categories.length ? categories : ["unclassified"] };
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
if (process.argv.includes("--validate-policy")) {
  const required = ["frontend", "auth", "tenant", "document", "extraction", "chat_rag", "notification", "gateway_opa", "contracts", "infrastructure", "ci_governance", "documentation"];
  if (required.some((key) => !policy[key])) process.exitCode = 1;
} else {
  const files = readFileSync(0, "utf8").split(/\r?\n/).filter(Boolean).map((line) => line.split("\t").at(-1));
  const result = classify(files);
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  if (result.some(({ categories }) => categories.includes("unclassified")))
    process.stderr.write("Unclassified paths require conservative full mandatory CI. All four required groups remain enabled.\n");
}

}
