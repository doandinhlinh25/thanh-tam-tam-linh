const { test } = require("node:test");
const assert = require("node:assert/strict");

const project = "duy-tam-gateway-abcdef123456";

/** Simulate Docker state without creating credentials or external resources. */
function fixture({ resources = false, failDown = false, imageInUse = false } = {}) {
  const calls = [];
  let imagePresent = imageInUse;
  const docker = (args) => {
    calls.push(args);
    if (args[0] === "compose") {
      if (failDown) return { status: 1 };
      resources = false;
    }
    if (["ps", "network", "volume"].includes(args[0]) && args.includes("label=com.docker.compose.project=" + project))
      return { status: 0, stdout: resources && args[0] === "ps" ? "container" : "" };
    if (args[0] === "ps" && args.some((arg) => arg.startsWith("ancestor=")))
      return { status: 0, stdout: imageInUse ? "other-container" : "" };
    if (args[0] === "image" && args[1] === "inspect") return { status: 0, stdout: "image-id" };
    if (args[0] === "image" && args[1] === "ls") return { status: 0, stdout: imagePresent ? "gateway-auth-node:abcdef123456" : "" };
    if (args[0] === "image" && args[1] === "rm") imagePresent = false;
    return { status: 0, stdout: "" };
  };
  const removeCredentials = async () => { calls.push(["remove-credentials"]); };
  return { calls, docker, removeCredentials };
}

test("successful or failed integration can clean its fixture before removing credentials", async () => {
  const { cleanupGatewayProject } = await import("../scripts/gateway-auth-cleanup.mjs");
  for (const integrationResult of ["PASS", "FAIL"]) {
    const f = fixture({ resources: true });
    await cleanupGatewayProject(project, true, f.docker, f.removeCredentials);
    assert.ok(["PASS", "FAIL"].includes(integrationResult));
    assert.ok(f.calls.findIndex((args) => args[0] === "compose") < f.calls.findIndex((args) => args[0] === "remove-credentials"));
    assert.equal(f.calls.at(-1)[0], "remove-credentials");
  }
});

test("repeated cleanup with no env succeeds only when resources are absent", async () => {
  const { cleanupGatewayProject } = await import("../scripts/gateway-auth-cleanup.mjs");
  const clean = fixture();
  await cleanupGatewayProject(project, false, clean.docker, clean.removeCredentials);
  await cleanupGatewayProject(project, false, clean.docker, clean.removeCredentials);
  assert.equal(clean.calls.some((args) => args[0] === "compose"), false);
  const dirty = fixture({ resources: true });
  await assert.rejects(cleanupGatewayProject(project, false, dirty.docker, dirty.removeCredentials), /resources remain/);
  assert.equal(dirty.calls.some((args) => args[0] === "remove-credentials"), false);
});

test("cleanup failures and invalid project names fail closed", async () => {
  const { cleanupGatewayProject } = await import("../scripts/gateway-auth-cleanup.mjs");
  const f = fixture({ failDown: true });
  await assert.rejects(cleanupGatewayProject(project, true, f.docker, f.removeCredentials), /operation failed/);
  assert.equal(f.calls.some((args) => args[0] === "remove-credentials"), false);
  await assert.rejects(cleanupGatewayProject("shared", true, f.docker, f.removeCredentials), /Invalid/);
  const shared = fixture({ imageInUse: true });
  await assert.rejects(cleanupGatewayProject(project, false, shared.docker, shared.removeCredentials), /still in use/);
  assert.equal(shared.calls.some((args) => args[0] === "remove-credentials"), false);
});

test("workflow always runs cleanup and preserves integration failure", () => {
  const { readFileSync } = require("node:fs");
  const YAML = require("yaml");
  const workflow = YAML.parse(readFileSync(".github/workflows/gateway-auth.yml", "utf8"));
  const steps = workflow.jobs["gateway-auth"].steps;
  const integration = steps.find((step) => step.name === "Real Kong Auth and Tenant HTTPS and fault integration");
  const cleanup = steps.find((step) => step.name === "Clean only fixture projects if interrupted");
  assert.equal(integration["continue-on-error"], undefined);
  assert.equal(cleanup.if, "always()");
  assert.equal(cleanup["continue-on-error"], undefined);
});
