import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { copyFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
export const profile = join(root, "infrastructure/local-auth");

export async function command(binary, args, options = {}) {
  return new Promise((done, reject) => {
    const child = spawn(binary, args, { cwd: root, env: process.env, stdio: ["ignore", "pipe", "pipe"], timeout: 30000, ...options });
    let output = "";
    for (const pipe of [child.stdout, child.stderr]) {
      pipe.setEncoding("utf8");
      pipe.on("data", part => { output += part; });
    }
    child.once("error", reject);
    child.once("close", code => done({ code: code ?? 1, output }));
  });
}

export async function docker(args, options) {
  const result = await command("docker", args, options);
  assert.equal(result.code, 0, `Docker ${args[0]} failed`);
  return result.output.trim();
}

export async function temporaryDirectory(t) {
  await mkdir(join(root, ".test-data"), { recursive: true });
  const path = await mkdtemp(join(root, ".test-data/local-auth-regression-"));
  t.after(() => rm(path, { recursive: true, force: true }));
  return path;
}

export async function cliFixture(t) {
  const directory = await temporaryDirectory(t);
  const target = join(directory, "infrastructure/local-auth");
  await mkdir(target, { recursive: true });
  // Include helpers as the CLI gains local modules; copy no credentials or generated state.
  for (const file of ["local-auth.mjs", "diagnostics.mjs"]) await copyFile(join(profile, file), join(target, file));
  return { directory, target, script: join(target, "local-auth.mjs") };
}
