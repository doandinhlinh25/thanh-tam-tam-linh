const { test } = require("node:test");
const assert = require("node:assert/strict");

test("CI path classification identifies supported areas and fails closed for unknown paths", async () => {
  const { classify } = await import("../.github/scripts/classify-ci-changes.mjs");
  assert.deepEqual(classify(["apps/web/src/App.tsx"])[0].categories, ["frontend"]);
  assert.ok(classify(["services/auth-service/index.ts"])[0].categories.includes("auth"));
  assert.ok(classify(["services/document-service/src/main.java"])[0].categories.includes("document"));
  assert.ok(classify(["contracts/openapi/common.yaml"])[0].categories.includes("contracts"));
  assert.deepEqual(classify(["new-area/file.txt"])[0].categories, ["unclassified"]);
  assert.throws(() => classify(["../escape"]));
});

test("PR candidate verification uses the checkout merge SHA in every protected workflow", () => {
  const { readFileSync } = require("node:fs");
  const workflows = ["auth-features", "backend-operations", "ci-required", "document-r1", "frontend", "gateway-auth"];
  for (const workflow of workflows) {
    const content = readFileSync(`.github/workflows/${workflow}.yml`, "utf8");
    assert.match(content, /PR_MERGE_SHA: \$\{\{ github\.sha \}\}/);
    assert.doesNotMatch(content, /github\.event\.pull_request\.merge_commit_sha/);
  }
});
