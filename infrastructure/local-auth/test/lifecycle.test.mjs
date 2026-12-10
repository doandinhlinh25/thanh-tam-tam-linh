import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { appendFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { command, docker, fakeDocker, runtimeFixture } from "./helpers.mjs";

test("recovery ignores broken startup settings while startup commands still reject them", async t => {
  for (const overrides of [
    { JWT_SECRET: "", AUTH_TRUSTED_PROXY_CIDRS: "0.0.0.0/0" },
    { AUTH_ORIGIN: "http://localhost:3043", WEB_PORT: "invalid" },
    { LOCAL_AUTH_DATA: "/untrusted/evidence/path", AUTH_TRUSTED_PROXY_CIDRS: "" }
  ]) {
    await t.test(Object.keys(overrides).join(","), async t => {
      const fixture = await runtimeFixture(t, overrides);
      const fake = await fakeDocker(fixture);
      const expected = overrides.LOCAL_AUTH_DATA ? /TLS data must stay inside/ : overrides.AUTH_ORIGIN ? /HTTPS localhost origin/ : /exact Kong peer/;
      for (const action of ["check", "build", "up", "smoke"]) {
        const result = await command(process.execPath, [fixture.script, action], { env: fake.env });
        assert.notEqual(result.code, 0, `${action} must retain full configuration validation`);
        assert.match(result.output, expected);
      }
      assert.deepEqual(await fake.calls(), [], "Invalid startup must fail before Docker");
      const status = await command(process.execPath, [fixture.script, "status"], { env: fake.env });
      assert.equal(status.code, 0, status.output);
      assert.match(status.output, /web: running \(healthy\)/);
      const down = await command(process.execPath, [fixture.script, "down"], { env: fake.env });
      assert.equal(down.code, 0, down.output);
      assert.match(down.output, /volumes retained/);
      const calls = await fake.calls();
      assert(calls.some(args => args[0] === "stop" && args.includes(fake.container)));
      assert(calls.some(args => args[0] === "rm" && args.includes(fake.container)));
      assert(calls.some(args => args[0] === "network" && args[1] === "rm" && args.includes(fake.network)));
      assert(!calls.some(args => args.includes("compose") || args.includes("volume") || args.includes("--volumes") || args.includes("prune")));
      for (const args of calls.filter(args => args[0] === "ps" || args[1] === "ls"))
        assert(args.includes(`label=com.docker.compose.project=${fixture.project}`));
    });
  }
});

test("recovery rejects ambiguous identity and foreign container/network ownership before mutation", async t => {
  for (const fault of ["identity", "worktree", "project", "service", "network"]) {
    await t.test(fault, async t => {
      const fixture = await runtimeFixture(t);
      const labels = {
        "com.docker.compose.project": fixture.project,
        "com.docker.compose.project.working_dir": fixture.target,
        "com.docker.compose.project.config_files": join(fixture.target, "compose.yaml"),
        "com.docker.compose.service": "web"
      };
      if (fault === "identity") await appendFile(fixture.envFile, `LOCAL_AUTH_PROJECT=${fixture.project}\n`);
      if (fault === "worktree") labels["com.docker.compose.project.working_dir"] = "/another/worktree";
      if (fault === "project") labels["com.docker.compose.project"] = "unrelated-project";
      if (fault === "service") labels["com.docker.compose.service"] = "unrelated-service";
      const fake = await fakeDocker(fixture, {
        containers: [{ id: "a".repeat(64), labels, state: "running", health: null }],
        ...(fault === "network" ? { networks: [{ id: "b".repeat(64), labels: {
          "com.docker.compose.project": fixture.project, "com.docker.compose.network": "unrelated-network"
        } }] } : {})
      });
      const result = await command(process.execPath, [fixture.script, "down"], { env: fake.env });
      assert.notEqual(result.code, 0);
      const calls = await fake.calls();
      assert(!calls.some(args => args[0] === "stop" || args.includes("rm") || args[0] === "logs"), "Ownership must pass before any recovery operation");
    });
  }
});

test("recovery is idempotent when no containers or networks remain", async t => {
  const fixture = await runtimeFixture(t);
  const fake = await fakeDocker(fixture, { containers: [], networks: [] });
  await rm(fixture.data, { recursive: true });
  for (const action of ["status", "down", "down"]) {
    const result = await command(process.execPath, [fixture.script, action], { env: fake.env });
    assert.equal(result.code, 0);
  }
  assert(!(await fake.calls()).some(args => args[0] === "stop" || args.includes("rm")));
});

test("recovery handles container states explicitly and refuses a concurrent removal", async t => {
  for (const state of ["running", "restarting", "paused", "created", "exited", "dead", "removing"]) {
    await t.test(state, async t => {
      const fixture = await runtimeFixture(t);
      const fake = await fakeDocker(fixture, {
        containers: [{ id: "a".repeat(64), labels: fakeLabels(fixture, "web"), state, health: null }]
      });
      const result = await command(process.execPath, [fixture.script, "down"], { env: fake.env });
      const calls = await fake.calls();
      if (["running", "restarting"].includes(state)) {
        assert.equal(result.code, 0, result.output);
        assert(calls.some(args => args[0] === "stop" && args.includes(fake.container)));
        assert(calls.some(args => args[0] === "rm" && args.includes(fake.container) && !args.includes("--force")));
      } else if (state === "paused") {
        assert.equal(result.code, 0, result.output);
        assert(calls.some(args => args[0] === "unpause" && args.includes(fake.container)));
        assert(calls.some(args => args[0] === "stop" && args.includes(fake.container)));
        assert(calls.some(args => args[0] === "rm" && args.includes(fake.container) && !args.includes("--force")));
      } else if (["created", "exited"].includes(state)) {
        assert.equal(result.code, 0, result.output);
        assert(!calls.some(args => args[0] === "stop" || args[0] === "unpause"));
        assert(calls.some(args => args[0] === "rm" && args.includes(fake.container) && !args.includes("--force")));
      } else if (state === "dead") {
        assert.equal(result.code, 0, result.output);
        assert(!calls.some(args => args[0] === "stop"));
        assert(calls.some(args => args[0] === "rm" && args.includes(fake.container) && args.includes("--force")));
      } else {
        assert.notEqual(result.code, 0);
        assert.match(result.output, /already being removed/);
        assert(!calls.some(args => ["logs", "stop", "unpause", "rm"].includes(args[0])));
      }
    });
  }
});

function fakeLabels(fixture, service) {
  return {
    "com.docker.compose.project": fixture.project,
    "com.docker.compose.project.working_dir": fixture.target,
    "com.docker.compose.project.config_files": join(fixture.target, "compose.yaml"),
    "com.docker.compose.service": service
  };
}

const image = process.env.LOCAL_AUTH_TEST_WEB_IMAGE;
test("real Docker recovery with broken config removes only owned containers/networks and retains volumes", {
  skip: image ? false : "Set LOCAL_AUTH_TEST_WEB_IMAGE to an existing FE image for Docker recovery regression",
  timeout: 60000
}, async t => {
  const fixture = await runtimeFixture(t);
  const project = `thanh-tam-auth-local-${randomBytes(4).toString("hex")}`;
  const other = `local-auth-unrelated-${randomBytes(4).toString("hex")}`;
  const volume = `${project}-regression-volume`;
  let ownedNetwork;
  let otherNetwork;
  let volumeCreated = false;
  const start = labels => docker(["run", "-d", "--no-healthcheck", "--memory", "32m", "--cpus", "0.25", ...labels,
    "--entrypoint", "sh", image, "-c", "trap 'exit 0' TERM; while :; do sleep 1; done"]);
  let owned;
  let unrelated;
  try {
    ownedNetwork = await docker(["network", "create", "--label", `com.docker.compose.project=${project}`,
      "--label", "com.docker.compose.network=edge", `${project}-edge`]);
    otherNetwork = await docker(["network", "create", "--label", `com.docker.compose.project=${other}`, `${other}-edge`]);
    await docker(["volume", "create", "--label", `com.docker.compose.project=${project}`, volume]);
    volumeCreated = true;
    owned = await start(["--network", ownedNetwork, "--mount", `type=volume,src=${volume},dst=/retained`,
      "--label", `com.docker.compose.project=${project}`, "--label", "com.docker.compose.service=web",
      "--label", `com.docker.compose.project.working_dir=${fixture.target}`,
      "--label", `com.docker.compose.project.config_files=${join(fixture.target, "compose.yaml")}`]);
    unrelated = await start(["--network", otherNetwork, "--label", `com.docker.compose.project=${other}`]);
    const marker = "retained-local-auth-fixture";
    await docker(["exec", owned, "sh", "-c", "printf '%s' retained-local-auth-fixture > /retained/marker"]);
    await docker(["pause", owned]);
    // Only stable project identity remains; credentials, trust, Origin and Compose are unavailable.
    await writeFile(fixture.envFile, `LOCAL_AUTH_PROJECT=${project}\nJWT_SECRET=\nAUTH_TRUSTED_PROXY_CIDRS=invalid\nAUTH_ORIGIN=invalid\n`);
    const status = await command(process.execPath, [fixture.script, "status"]);
    assert.equal(status.code, 0, status.output);
    assert.match(status.output, /web: paused/);
    for (const action of ["down", "down"]) {
      const result = await command(process.execPath, [fixture.script, action]);
      assert.equal(result.code, 0, result.output);
    }
    assert.equal(await docker(["ps", "-aq", "--filter", `label=com.docker.compose.project=${project}`]), "");
    assert.equal(await docker(["network", "ls", "-q", "--filter", `label=com.docker.compose.project=${project}`]), "");
    assert.equal(await docker(["inspect", "--format", "{{.State.Running}}", unrelated]), "true");
    assert.equal(await docker(["network", "inspect", "--format", "{{.Id}}", otherNetwork]), otherNetwork);
    assert.equal(await docker(["volume", "inspect", "--format", "{{.Name}}", volume]), volume);
    const reader = await docker(["run", "--rm", "--memory", "32m", "--network", "none", "--mount", `type=volume,src=${volume},dst=/retained,readonly`,
      "--entrypoint", "cat", image, "/retained/marker"]);
    assert.equal(reader, marker, "Retained data must survive recovery");
  } finally {
    // Delete only disposable resources created above, never any pre-existing volume/data.
    if (owned) await command("docker", ["rm", "-f", owned]);
    if (unrelated) await command("docker", ["rm", "-f", unrelated]);
    if (ownedNetwork) await command("docker", ["network", "rm", ownedNetwork]);
    if (otherNetwork) await command("docker", ["network", "rm", otherNetwork]);
    if (volumeCreated) await command("docker", ["volume", "rm", volume]);
  }
});
