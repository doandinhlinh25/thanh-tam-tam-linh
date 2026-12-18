const { test } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync, spawnSync } = require("node:child_process");
const { mkdtempSync, writeFileSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const path = require("node:path");

test("candidate identity accepts exact merge parents and rejects head-only, stale and incomplete runs", () => {
  const directory = mkdtempSync(path.join(tmpdir(), "ci-candidate-"));
  const helper = path.resolve(".github/scripts/verify-ci-candidate.mjs");
  const git = (...args) => execFileSync("git", args, { cwd: directory, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  try {
    git("init", "-b", "base");
    git("config", "user.name", "CI fixture");
    git("config", "user.email", "ci-fixture@example.invalid");
    git("config", "commit.gpgsign", "false");
    writeFileSync(path.join(directory, "base.txt"), "base\n");
    git("add", "base.txt"); git("commit", "-m", "base fixture");
    const base = git("rev-parse", "HEAD");
    git("switch", "-c", "feature");
    writeFileSync(path.join(directory, "feature.txt"), "feature\n");
    git("add", "feature.txt"); git("commit", "-m", "feature fixture");
    const head = git("rev-parse", "HEAD");
    git("switch", "base"); git("merge", "--no-ff", "feature", "-m", "candidate fixture");
    const candidate = git("rev-parse", "HEAD");
    const identity = { EVENT_NAME: "pull_request", PR_HEAD_SHA: head, PR_BASE_SHA: base,
      PR_MERGE_SHA: candidate, PR_NUMBER: "1", RUN_ID: "1", RUN_ATTEMPT: "1",
      GITHUB_REPOSITORY: "fixture/repository", GITHUB_SHA: candidate };
    const check = (changes = {}) => spawnSync(process.execPath, [helper], {
      cwd: directory, encoding: "utf8", env: { ...process.env, ...identity, ...changes },
    });
    assert.equal(check().status, 0);
    assert.notEqual(check({ PR_HEAD_SHA: base }).status, 0);
    assert.notEqual(check({ PR_MERGE_SHA: head }).status, 0);
    assert.notEqual(check({ PR_BASE_SHA: "" }).status, 0);
    assert.equal(check({ EVENT_NAME: "workflow_dispatch" }).status, 0);
    assert.notEqual(check({ EVENT_NAME: "workflow_dispatch", GITHUB_SHA: head }).status, 0);
    assert.notEqual(check({ EVENT_NAME: "workflow_dispatch", RUN_ID: "" }).status, 0);
    assert.notEqual(check({ EVENT_NAME: "unknown" }).status, 0);
    git("checkout", "--detach", head);
    assert.notEqual(check({ PR_MERGE_SHA: head }).status, 0);
  } finally {
    assert.equal(path.dirname(path.resolve(directory)), path.resolve(tmpdir()));
    assert.ok(path.basename(directory).startsWith("ci-candidate-"));
    rmSync(directory, { recursive: true, force: true });
  }
});
