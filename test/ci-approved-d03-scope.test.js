const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");

test("scope checker accepts auth and rejects unrelated files", { skip: process.platform === "win32" }, () => {
  const check = (input) => spawnSync("bash", [".github/scripts/check-auth-scope.sh"], { input, encoding: "utf8" });
  assert.equal(check("services/auth-service/index.ts\n").status, 0);
  assert.equal(check("apps/web/src/App.tsx\n").status, 0);
  assert.notEqual(check(".github/scripts/unreviewed.mjs\n").status, 0);
  assert.notEqual(check("services/unrelated-service/private.ts\n").status, 0);
  assert.notEqual(check("../outside\n").status, 0);
});

test("D04 scope accepts reviewed paths only", { skip: process.platform === "win32" }, () => {
  const check = (input, reviewed = true) => reviewed
    ? spawnSync("bash", [".github/scripts/check-auth-scope.sh"], { input, encoding: "utf8" })
    : spawnSync("bash", ["-c",
      'git() { echo mismatch; }; export -f git; exec bash .github/scripts/check-auth-scope.sh'],
      { input, encoding: "utf8" });
  for (const file of [
    ".github/workflows/document-chunking.yml",
    "services/document-service/pom.xml",
    "services/document-service/src/main/java/com/linh/document/services/chunking/ChunkingService.java",
    "services/document-service/src/test/resources/chunking/cl100k-golden.json"
  ]) {
    assert.equal(check(file + "\n").status, 0, file);
    assert.notEqual(check(file + "\n", false).status, 0, file);
    assert.notEqual(check(file + ".other\n").status, 0, file);
  }
  assert.notEqual(check("services/document-service/src/main/java/com/linh/document/services/chunking/Unrelated.java\n").status, 0);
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


test("P1 recovery exception requires the exact pinned checkpoint and explicit paths", async () => {
  const { isApprovedIntegrationFile } = await import("../.github/scripts/check-approved-d03-scope.mjs");
  const file = "services/document-service/src/main/java/com/linh/document/services/queue/impl/PendingExtractionRecovery.java";
  const calls = [];
  const status = (args) => {
    calls.push(args);
    if (args[0] === "diff") return args[3] === "c33e144b3dcb774f07dba9dcfc4e882692212a61" ? 1 :
      args[3] === "cf608f15a05140944c885a25bb0d1083b2d73258" ? 1 : 0;
    return 0;
  };
  assert.equal(isApprovedIntegrationFile(file, status), true);
  assert.ok(calls.some((args) => args.includes("7e01dbbdf0e2c6dd2c802be3224f091c7aacfd5b")));
  assert.equal(isApprovedIntegrationFile(file + ".other", status), false);
  assert.equal(isApprovedIntegrationFile(file, (args) =>
    args.includes("7e01dbbdf0e2c6dd2c802be3224f091c7aacfd5b") ? 1 : status(args)), false);
});

test("authorized expired-prepared recovery test is an exact-path exception", async () => {
  const { isApprovedIntegrationFile } = await import("../.github/scripts/check-approved-d03-scope.mjs");
  const file = "services/document-service/src/test/java/com/linh/document/services/extraction/impl/ExtractionReservationServiceTest.java";
  const commands = [];
  const statuses = [0, 0, 0, 0, 0, 0, 1, 1];
  assert.equal(isApprovedIntegrationFile(file, (args) => { commands.push(args); return statuses.shift(); }), true);
  assert.ok(commands.some((args) => args.includes("7e01dbbdf0e2c6dd2c802be3224f091c7aacfd5b")));
  assert.equal(isApprovedIntegrationFile(file + ".other", () => 0), false);
});

test("auth workflow retains pinned dependency enforcement", () => {
  const { readFileSync } = require("node:fs");
  const YAML = require("yaml");
  const workflow = YAML.parse(readFileSync(".github/workflows/auth-features.yml", "utf8"));
  const scope = workflow.jobs["auth-features"].steps.find((step) => step.name === "Enforce Auth and Actor dependency scope").run;
  assert.ok(scope.includes("check-approved-d03-scope.mjs"));
  assert.ok(scope.includes("check-auth-scope.sh"));
  const execution = scope.indexOf("bash .github/scripts/check-auth-scope.sh");
  assert.ok(execution > 0);
  for (const file of ["check-auth-scope.sh", "check-approved-d03-scope.mjs"])
    assert.ok(scope.indexOf("git hash-object --no-filters .github/scripts/" + file) > 0 &&
      scope.indexOf("git hash-object --no-filters .github/scripts/" + file) < execution);
  const checkerBlob = spawnSync("git", ["rev-parse", "HEAD:.github/scripts/check-approved-d03-scope.mjs"], { encoding: "utf8" });
  assert.equal(checkerBlob.status, 0);
  assert.ok(scope.includes(checkerBlob.stdout.trim()));
  assert.ok(scope.includes("set -euo pipefail"));
});

test("SEC01 dependency exceptions require exact reviewed blobs", { skip: process.platform === "win32" }, () => {
  const files = ["apps/web/package.json", "apps/web/package-lock.json", "services/tenant-service/package.json", "services/tenant-service/services/tenant.service.ts", "services/tenant-service/test/public-tenant-course.integration.test.ts"];
  const check = (file, blob) => spawnSync("bash", ["-c",
    'git() { if [[ "$1" == ls-files ]]; then printf "100644 %s 0\\t%s\\n" "$SEC01_TEST_BLOB" "$4"; elif [[ "$1" == diff ]]; then return 0; else return 1; fi; }; export -f git; exec bash .github/scripts/check-auth-scope.sh'],
    { input: file + "\n", encoding: "utf8", env: { ...process.env, SEC01_TEST_BLOB: blob } });
  for (const file of files) {
    const hash = spawnSync("git", ["hash-object", "--path=" + file, file], { encoding: "utf8" });
    assert.equal(hash.status, 0);
    assert.equal(check(file, hash.stdout.trim()).status, 0, file);
    assert.notEqual(check(file, "0000000000000000000000000000000000000000").status, 0, file);
    const unrelated = file.startsWith("apps/web/") ? "services/unrelated-service/private.ts" : file + ".other";
    assert.notEqual(check(unrelated, hash.stdout.trim()).status, 0, unrelated);
  }
});
