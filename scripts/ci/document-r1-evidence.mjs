import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { readEnv } from "../sandbox-env.mjs";

// Artifacts contain only these logs and this summary, never .env, fixtures or DB dumps.
const directory = path.resolve(".test-data/ci-document-r1");
fs.mkdirSync(directory, { recursive: true });
const envFile = path.resolve("infrastructure/sandbox/.env");
const env = fs.existsSync(envFile) ? readEnv(envFile) : {};
const secrets = Object.entries(env)
  .filter(([key, value]) => /PASSWORD|TOKEN|SECRET|KEY/.test(key) && value)
  .flatMap(([, value]) => [value, encodeURIComponent(value)])
  .sort((left, right) => right.length - left.length);
for (const name of fs.readdirSync(directory).filter((name) => name.endsWith(".log"))) {
  const filename = path.join(directory, name);
  let log = fs.readFileSync(filename, "utf8");
  for (const secret of secrets) log = log.replaceAll(secret, "[redacted]");
  log = log.replace(/(tokenAdmin=)[^\s;"']+/g, "$1[redacted]");
  fs.writeFileSync(filename, log);
}
const logFile = path.join(directory, "upload-e2e.log");
const log = fs.existsSync(logFile) ? fs.readFileSync(logFile, "utf8") : "";
const checks = Object.fromEntries(Array.from({ length: 7 }, (_, index) => {
  const name = "U" + (index + 1);
  return [name, log.includes("PASS " + name + ":") ? "PASS" : "NOT VERIFIED"];
}));
const head = spawnSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).stdout.trim();
const run = [process.env.GITHUB_SERVER_URL, process.env.GITHUB_REPOSITORY, "actions/runs", process.env.GITHUB_RUN_ID].join("/");
const status = process.env.CI_JOB_STATUS || "unknown";
const allCasesPassed = Object.values(checks).every((value) => value === "PASS") && log.includes("PASS U1-U7:");
const report = { head, run, attempt: process.env.GITHUB_RUN_ATTEMPT, jobStatus: status, allCasesPassed, checks };
fs.writeFileSync(path.join(directory, "result.json"), JSON.stringify(report, null, 2) + "\n");
fs.writeFileSync(path.join(directory, "summary.md"), [
  "# PR #11 Document MongoDB R1 evidence", "", "- Exact checkout: `" + head + "`",
  "- Run: " + run, "- CI job status before report: " + status,
  "- All U1-U7 verified: " + allCasesPassed, "", "| Case | Result |", "| --- | --- |",
  ...Object.entries(checks).map(([name, result]) => "| " + name + " | " + result + " |"), "",
  "Node regression/build, typecheck, Mongo ACL, Java/Redis, live Docker permissions and smoke logs are separate evidence files.",
  "NOT VERIFIED means the case did not produce a passing marker; never treat a missing log as success.",
  "No production cutover, volume deletion, SQL import or independent reviewer approval is performed by this workflow.", ""
].join("\n"));
if (status === "success" && !allCasesPassed) throw new Error("Required U1-U7 evidence is incomplete");
