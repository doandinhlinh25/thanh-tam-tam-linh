const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");

test("scope checker accepts auth and rejects unrelated files", { skip: process.platform === "win32" }, () => {
  const check = (input) => spawnSync("bash", [".github/scripts/check-auth-scope.sh"], { input, encoding: "utf8" });
  assert.equal(check("services/auth-service/index.ts\n").status, 0);
  assert.notEqual(check("services/unrelated-service/private.ts\n").status, 0);
  assert.notEqual(check("../outside\n").status, 0);
});

test("approved integration files require pinned ancestry and exact reviewed content", async () => {
  const { isApprovedIntegrationFile } = await import("../.github/scripts/check-approved-d03-scope.mjs");
  const statuses = [0, 0, 0, 1, 0];
  assert.equal(isApprovedIntegrationFile("infrastructure/gateway/kong/plugins/opa-authorizer/handler.lua", () => statuses.shift()), true);
  for (const result of [[1], [0, 1], [0, 0, 1], [0, 0, 0, 0], [0, 0, 0, 1, 1], [0, 0, 0, null], [0, 0, 0, 1, null]]) {
    const remaining = [...result];
    assert.equal(isApprovedIntegrationFile("services/document-service/file.java", () => remaining.shift()), false);
  }
  for (const file of ["", "../file", "/file", "a\\b", "a//b"])
    assert.equal(isApprovedIntegrationFile(file, () => 0), false);
});

test("integration exception compares the pinned checkpoint with the current tree", async () => {
  const { isApprovedIntegrationFile } = await import("../.github/scripts/check-approved-d03-scope.mjs");
  const commands = [];
  const statuses = [0, 0, 0, 1, 0];
  const file = "infrastructure/gateway/kong/plugins/opa-authorizer/handler.lua";
  assert.equal(isApprovedIntegrationFile(file, (args) => { commands.push(args); return statuses.shift(); }), true);
  assert.deepEqual(commands.at(-1).slice(-2), ["--", ":(literal)" + file]);
  assert.equal(commands.at(-1).includes("HEAD"), true);
});

test("workflow pins gate implementations before executing them", () => {
  const { readFileSync } = require("node:fs");
  const YAML = require("yaml");
  const workflow = YAML.parse(readFileSync(".github/workflows/auth-features.yml", "utf8"));
  const scope = workflow.jobs["auth-features"].steps.find((step) => step.name === "Enforce Auth and Actor dependency scope").run;
  const execution = scope.indexOf("bash .github/scripts/check-auth-scope.sh");
  assert.ok(execution > 0);
  for (const file of ["check-auth-scope.sh", "check-approved-d03-scope.mjs"])
    assert.ok(scope.indexOf("git hash-object --no-filters .github/scripts/" + file) > 0 &&
      scope.indexOf("git hash-object --no-filters .github/scripts/" + file) < execution);
  assert.ok(scope.includes("set -euo pipefail"));
});
