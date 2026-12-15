const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");

test("scope checker accepts auth and reviewed integration and rejects unrelated files", { skip: process.platform === "win32" }, () => {
  const check = (input) => spawnSync("bash", [".github/scripts/check-auth-scope.sh"], { input, encoding: "utf8" });
  assert.equal(check("services/auth-service/index.ts\ninfrastructure/gateway/kong/plugins/opa-authorizer/handler.lua\n").status, 0);
  assert.notEqual(check("services/unrelated-service/private.ts\n").status, 0);
  assert.notEqual(check("../outside\n").status, 0);
});

test("approved integration files require pinned ancestry and exact reviewed content", async () => {
  const { isApprovedIntegrationFile } = await import("../.github/scripts/check-approved-d03-scope.mjs");
  const statuses = [0, 0, 1, 0];
  assert.equal(isApprovedIntegrationFile("infrastructure/gateway/kong/plugins/opa-authorizer/handler.lua", () => statuses.shift()), true);
  for (const result of [[1], [0, 1], [0, 0, 0], [0, 0, 1, 1], [0, 0, null], [0, 0, 1, null]]) {
    const remaining = [...result];
    assert.equal(isApprovedIntegrationFile("services/document-service/file.java", () => remaining.shift()), false);
  }
  for (const file of ["", "../file", "/file", "a\\b", "a//b"])
    assert.equal(isApprovedIntegrationFile(file, () => 0), false);
});

test("real Git checkpoint accepts reviewed Gateway content and rejects unapproved paths", async () => {
  const { isApprovedIntegrationFile } = await import("../.github/scripts/check-approved-d03-scope.mjs");
  const { spawnSync } = require("node:child_process");
  const checkpoint = "cf608f15a05140944c885a25bb0d1083b2d73258";
  const gitAtCheckpoint = (args) => spawnSync("git", args.map((arg) => arg === "HEAD" ? checkpoint : arg), { encoding: "utf8" }).status;
  assert.equal(isApprovedIntegrationFile("infrastructure/gateway/kong/plugins/opa-authorizer/handler.lua", gitAtCheckpoint), true);
  assert.equal(isApprovedIntegrationFile("package.json", gitAtCheckpoint), false);
  assert.equal(isApprovedIntegrationFile("untracked-outside-scope.txt", gitAtCheckpoint), false);
});
