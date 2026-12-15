import { spawnSync } from "node:child_process";
import { lstat, readdir, rm } from "node:fs/promises";
import { resolve, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const projectPattern = /^duy-tam-gateway-([a-f0-9]{12})$/;
const imagePrefixes = ["gateway-auth-node", "gateway-auth-kong", "gateway-auth-document", "gateway-auth-s3", "gateway-auth-mc", "gateway-auth-d03"];

/** Clean and verify one uniquely named fixture, keeping credentials until Docker is finished. */
export async function cleanupGatewayProject(project, envExists, docker, removeCredentials) {
  const match = projectPattern.exec(project);
  if (!match) throw new Error("Invalid gateway fixture project");
  const checked = (args) => {
    const result = docker(args);
    if (result.error || result.status !== 0) throw new Error("Gateway cleanup Docker operation failed");
    return (result.stdout || "").trim();
  };
  const resources = () => [
    checked(["ps", "-aq", "--filter", "label=com.docker.compose.project=" + project]),
    checked(["network", "ls", "-q", "--filter", "label=com.docker.compose.project=" + project]),
    checked(["volume", "ls", "-q", "--filter", "label=com.docker.compose.project=" + project])
  ].some(Boolean);
  checked(["info", "--format", "{{.ServerVersion}}"]);
  if (envExists) {
    const directory = ".test-data/" + project;
    checked(["compose", "--profile", "test", "--project-name", project, "--env-file", directory + "/.env",
      "-f", "infrastructure/gateway/test/compose.yaml", "down", "--volumes", "--remove-orphans", "--timeout", "10"]);
  }
  if (resources()) throw new Error("Gateway fixture resources remain after cleanup");
  const tags = new Set(checked(["image", "ls", "--format", "{{.Repository}}:{{.Tag}}"]).split(/\r?\n/));
  for (const prefix of imagePrefixes) {
    const tag = prefix + ":" + match[1];
    if (!tags.has(tag)) continue;
    const id = checked(["image", "inspect", "--format", "{{.Id}}", tag]);
    if (!id || checked(["ps", "-aq", "--filter", "ancestor=" + id]))
      throw new Error("Gateway fixture image is still in use");
    checked(["image", "rm", tag]);
  }
  const remainingTags = new Set(checked(["image", "ls", "--format", "{{.Repository}}:{{.Tag}}"]).split(/\r?\n/));
  if (imagePrefixes.some((prefix) => remainingTags.has(prefix + ":" + match[1])))
    throw new Error("Gateway fixture images remain after cleanup");
  await removeCredentials();
}

/** Verify fixture paths and remove only known credential files after successful cleanup. */
async function main() {
  const data = resolve(root, ".test-data");
  let entries;
  try {
    const stat = await lstat(data);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error("Invalid gateway fixture root");
    entries = await readdir(data, { withFileTypes: true });
  }
  catch (error) { if (error.code === "ENOENT") return; throw error; }
  for (const entry of entries.filter((item) => item.name.startsWith("duy-tam-gateway-"))) {
    if (!projectPattern.test(entry.name) || !entry.isDirectory()) throw new Error("Invalid gateway fixture directory");
    const directory = join(data, entry.name);
    const exists = async (name) => {
      try {
        const stat = await lstat(join(directory, name));
        if (!stat.isFile() || stat.isSymbolicLink()) throw new Error("Invalid gateway credential file");
        return true;
      } catch (error) { if (error.code === "ENOENT") return false; throw error; }
    };
    const docker = (args) => spawnSync("docker", args, { cwd: root, encoding: "utf8", timeout: 180000, windowsHide: true });
    await cleanupGatewayProject(entry.name, await exists(".env"), docker, async () => {
      for (const name of [".env", "key.pem", "cert.pem", "users.acl"]) {
        if (await exists(name)) await rm(join(directory, name));
      }
    });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch(() => { console.error("Gateway fixture cleanup failed; inspect owned resources without exposing credentials"); process.exitCode = 1; });
