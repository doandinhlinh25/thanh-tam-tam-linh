import { execFileSync } from "node:child_process";
import { writeFileSync, mkdirSync } from "node:fs";

const value = (name) => process.env[name] ?? "";
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const actual = git("rev-parse", "HEAD");
const record = {
  event: value("EVENT_NAME"),
  prHead: value("PR_HEAD_SHA"),
  base: value("PR_BASE_SHA"),
  actualCheckout: actual,
  mergeCandidate: value("PR_MERGE_SHA"),
  runId: value("RUN_ID"),
  runAttempt: value("RUN_ATTEMPT"),
  repository: value("GITHUB_REPOSITORY"),
  prNumber: value("PR_NUMBER"),
};
mkdirSync(".test-data/ci-candidate", { recursive: true });
writeFileSync(".test-data/ci-candidate/identity.json", JSON.stringify(record, null, 2) + "\n");
if (record.event === "pull_request") {
  if (!record.prHead || !record.base || !record.mergeCandidate || !record.prNumber || !record.repository || !record.runId || !record.runAttempt)
    throw new Error("Missing PR candidate identity");
  const parents = git("show", "-s", "--format=%P", actual).split(" ");
  if (actual !== record.mergeCandidate || parents.length !== 2 || parents[0] !== record.base || parents[1] !== record.prHead ||
      git("merge-base", "--is-ancestor", record.base, actual) !== "" || git("merge-base", "--is-ancestor", record.prHead, actual) !== "")
    throw new Error(`Checkout is not the PR merge candidate for supplied base: ${JSON.stringify(record)}`);
} else if (record.event === "push" || record.event === "workflow_dispatch") {
  if (!record.runId || !record.runAttempt || value("GITHUB_SHA") !== actual)
    throw new Error(`Invalid non-PR checkout identity: ${JSON.stringify(record)}`);
} else {
  throw new Error(`Unsupported event type: ${record.event}`);
}
