const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, existsSync } = require('node:fs');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const YAML = require('yaml');
const read = (path) => readFileSync(path, 'utf8');
const kong = YAML.parse(read('infrastructure/gateway/kong/kong.yml'));

test('public Tenant gateway admits only four read shapes and leaves ID validation to Tenant', () => {
  const service = kong.services.find((item) => item.name === 'tenant-public-read-service');
  assert.equal(service.host, 'tenant-service');
  assert.equal(service.port, 8080);
  assert.equal(service.retries, 0);
  assert.equal(service.connect_timeout, 3000);
  assert.equal(service.read_timeout, 10000);
  assert.equal(service.write_timeout, 10000);
  assert.equal(service.plugins, undefined);
  assert.equal(service.routes.length, 4);
  const matches = (path, method) => service.routes.filter((route) => route.methods.includes(method) &&
    route.paths.some((pattern) => new RegExp('^' + pattern.slice(1)).test(path)));
  for (const route of service.routes) {
    assert.deepEqual(route.methods, ['GET', 'HEAD', 'OPTIONS']);
    assert.deepEqual(route.protocols, ['https']);
    assert.equal(route.strip_path, false);
    assert.equal(route.path_handling, 'v0');
    assert.equal(route.plugins, undefined);
  }
  for (const id of ['a'.repeat(24), 'A'.repeat(24), 'not-an-id', '%2F', '%zz']) {
    for (const path of ['/api/v1/tenants', `/api/v1/tenants/${id}`,
      `/api/v1/tenants/${id}/courses`, `/api/v1/tenants/${id}/courses/${id}`]) {
      for (const method of ['GET', 'HEAD', 'OPTIONS']) assert.equal(matches(path, method).length, 1, path);
      for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) assert.equal(matches(path, method).length, 0);
    }
  }
  for (const path of ['/prefix/api/v1/tenants', '/API/v1/tenants', '/api/v1/tenants/',
    '/api/v1/tenants/a/courses/', '/api/v1/tenants/a/courses/b/extra', '/api/v1/tenants/a/dashboard',
    '/api/v1/tenants/a/documents', '/api/v1/tenants/a/feedback', '/internal/auth/introspect', '/admin/tenant', '/health/ready']) {
    for (const method of ['GET', 'HEAD', 'OPTIONS']) assert.equal(matches(path, method).length, 0, path);
  }
});

test('Tenant HTTPS fixture has isolated app credentials and shares only its built Node image', () => {
  const fixture = YAML.parse(read('infrastructure/gateway/test/compose.yaml'));
  const tenant = fixture.services['tenant-service'];
  const auth = fixture.services['auth-service'];
  assert.equal(tenant.image, auth.image);
  assert.equal(tenant.build, undefined);
  assert.equal(tenant.environment.NODE_ENV, 'production');
  assert.equal(tenant.environment.JWT_SECRET, undefined);
  assert.match(tenant.environment.MONGODB_URI, /TENANT_MONGO_USERNAME.*tenant_gateway.*appName=gateway-tenant-service/);
  assert.match(auth.environment.MONGODB_URI, /AUTH_MONGO_USERNAME.*auth_gateway/);
  for (const service of Object.values(fixture.services)) assert.equal(service.ports, undefined);
  for (const name of ['auth-service', 'tenant-service', 'runner', 'tenant-auth-probe']) {
    for (const key of Object.keys(fixture.services[name].environment)) assert.doesNotMatch(key, /^MONGO_(USERNAME|PASSWORD)$/);
  }
  assert.ok(fixture.services.runner.volumes.includes('../../../contracts:/app/contracts:ro'));
  assert.ok(fixture.services.kong.volumes.includes('../kong/kong.yml:/etc/kong/kong.yml:ro'));
  assert.ok(fixture.networks.edge.internal && fixture.networks.database.internal);
  const bootstrap = read('infrastructure/gateway/test/mongo-init.js');
  assert.match(bootstrap, /tenant_gateway/);
  assert.match(bootstrap, /roles: \[\{ role: "readWrite", db: name \}\]/);
  const runner = read('scripts/gateway-auth.mjs');
  assert.match(runner, /docker\(\["build", "auth-service"\]\);\s*docker\(\["build", "kong"\]\)/);
  assert.doesNotMatch(runner, /\["build", "auth-service", "kong"\]/);
});

test('raw HTTPS client preserves targets, bounds bytes and keeps cookie/TLS controls', async () => {
  const source = read('test/helpers/gateway-https-client.mjs');
  assert.doesNotMatch(source, /new URL\(|rejectUnauthorized|NODE_TLS_REJECT_UNAUTHORIZED/);
  assert.match(source, /path, method/);
  assert.match(source, /MAX_GATEWAY_TEST_RESPONSE_BYTES/);
  assert.match(source, /AbortSignal.timeout\(20000\)/);
  assert.match(source, /if \(http\) for/);
  assert.match(source, /key.toLowerCase\(\)/);
  const { requestGateway } = await import('./helpers/gateway-https-client.mjs');
  assert.throws(() => requestGateway('/path\r\nBad'), /Invalid fixture/);
  assert.throws(() => requestGateway('/path', { rawStatuses: [200] }), /Only explicit boundary/);
});

test('fault controls stay private, scope Mongo to Tenant and enforce cleanup on failed phases', () => {
  const fixture = YAML.parse(read('infrastructure/gateway/test/compose.yaml'));
  assert.notEqual(fixture.services['tenant-auth-probe'].networks.edge.ipv4_address, fixture.services.fault.networks.edge.ipv4_address);
  assert.match(read('infrastructure/gateway/test/mongo-fault.js'), /appName: "gateway-tenant-service"/);
  assert.match(read('infrastructure/gateway/test/mongo-fault.js'), /failCommands: \["aggregate"\]/);
  const probe = read('test/gateway-tenant-course-auth-probe.mjs');
  assert.match(probe, /timingSafeEqual/);
  assert.match(probe, /armed && count === 2/);
  assert.match(probe, /fetch\('http:\/\/auth-service:8080'/);
  assert.match(probe, /if \(mode === 'slow'\) return;/);
  assert.doesNotMatch(probe, /console\.(log|error).*cookie/);
  const script = read('scripts/gateway-auth.mjs');
  assert.match(script, /"--profile", "test"/);
  assert.match(script, /GATEWAY_TEST_ABORT_AFTER_PHASE/);
  assert.match(script, /export async function prepareGatewayFixture\([\s\S]*?await rm\(directory, \{ recursive: true, force: true \}\)/);
  assert.match(script, /throw new Error\("Controlled fixture failure/);
  const runnerStart = script.indexOf('export async function runGatewayIntegration()');
  const abortValidation = script.indexOf('if (abortAfter && abortAfter !== "tenant-functional")', runnerStart);
  const dockerPreflight = script.indexOf('requireDocker();', runnerStart);
  const fixtureSetup = script.indexOf('await prepareGatewayFixture(directory, env)', runnerStart);
  assert.ok(runnerStart >= 0 && abortValidation > runnerStart && abortValidation < dockerPreflight && dockerPreflight < fixtureSetup,
    'Reject an invalid abort phase before Docker checks or fixture directory/secret creation');
  assert.match(script, /com.docker.compose.project=/);
  assert.match(script, /secretScan/);
  const workflow = YAML.parse(read('.github/workflows/gateway-auth.yml'));
  const steps = workflow.jobs['gateway-auth'].steps;
  assert.ok(steps.some((step) => step.run?.includes('test/gateway-tenant-course-config.test.js')));
  assert.ok(steps.some((step) => step.if === 'always()' && step.run?.includes('node scripts/gateway-auth-cleanup.mjs')));
  const cleanup = read('scripts/gateway-auth-cleanup.mjs');
  assert.match(cleanup, /com\.docker\.compose\.project=/);
  assert.match(cleanup, /resources remain after cleanup/);
  const artifact = steps.find((step) => step.uses?.startsWith('actions/upload-artifact'));
  assert.doesNotMatch(artifact.with.path, /\.env|key\.pem|tenant-session/);
});

test('fixture setup removes generated files when OpenSSL cannot create TLS material', async () => {
  const { prepareGatewayFixture } = await import('../scripts/gateway-auth.mjs');
  const parent = await mkdtemp(join(tmpdir(), 'gateway-fixture-setup-'));
  const directory = join(parent, 'duy-tam-gateway-fixture');
  try {
    await assert.rejects(prepareGatewayFixture(directory, { FIXTURE_TEST_SECRET: 'fixture-only-value' },
      join(parent, 'missing-openssl')), /generated files were removed/);
    assert.equal(existsSync(directory), false, 'failed setup must remove the generated fixture directory');
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});

test('tenant management contract and Kong management routes describe the same operations', () => {
  const contract = YAML.parse(read('contracts/openapi/tenant-management.v1.yaml'));
  const service = kong.services.find((item) => item.name === 'tenant-management-service');
  assert.equal(service.host, 'tenant-service');
  assert.equal(service.port, 8080);
  assert.equal(service.retries, 0);
  assert.equal(service.plugins, undefined);
  for (const route of service.routes) {
    assert.deepEqual(route.protocols, ['https']);
    assert.equal(route.strip_path, false);
    assert.equal(route.plugins, undefined);
    assert.ok(route.paths.every((p) => p.startsWith('~/api/v1/admin/tenant/') && p.endsWith('$')));
  }
  const allRoutes = kong.services.flatMap((s) => (s.routes ?? []).map((r) => ({ ...r, service: s.name })));
  const owners = (path, method) => allRoutes.filter((r) => (r.methods ?? [method]).includes(method) &&
    (r.paths ?? []).some((p) => (p.startsWith('~') ? new RegExp('^' + p.slice(1)).test(path) : path.startsWith(p))))
    .map((r) => r.service);
  const id = 'a'.repeat(24);
  const operations = Object.entries(contract.paths).flatMap(([path, item]) =>
    Object.keys(item).map((method) => [path.replace(/\{[^}]+\}/g, id), method.toUpperCase()]));
  assert.equal(operations.length, 25);
  for (const [path, method] of operations) {
    assert.deepEqual(owners(path, method), ['tenant-management-service'], `${method} ${path}`);
    assert.deepEqual(owners(path, 'OPTIONS'), ['tenant-management-service'], `OPTIONS ${path}`);
    const op = contract.paths[Object.keys(contract.paths).find((p) => p.replace(/\{[^}]+\}/g, id) === path)][method.toLowerCase()];
    const headers = (op.parameters ?? []).map((p) => p.$ref).filter(Boolean);
    if (method === 'GET') assert.ok(!headers.includes('#/components/parameters/csrf') && !headers.includes('#/components/parameters/origin'), path);
    else assert.ok(headers.includes('#/components/parameters/origin') && headers.includes('#/components/parameters/csrf'), path);
  }
  const base = '/api/v1/admin/tenant';
  for (const path of [`${base}/my-tenants`, `${base}/${id}/detail`, `${base}/list`, `${base}/detail/${id}`, `${base}/stats/${id}`,
    '/api/v1/admin/account-admin/create', `${base}/${id}/members/add/extra`, `/prefix${base}/create`, `${base}/create/`])
    for (const method of ['GET', 'POST', 'PATCH', 'DELETE']) assert.deepEqual(owners(path, method), [], `${method} ${path}`);
  const tenantIndex = read('services/tenant-service/index.ts');
  assert.match(tenantIndex, /app\.use\("\/api\/v1\/admin", adminRoutes\)/);
  const express = ['tenant', 'membership', 'course'].flatMap((name) =>
    [...read(`services/tenant-service/routes/admin/${name}.route.ts`).matchAll(/router\.(get|post|patch|delete)\(\s*"([^"]+)"/g)]
      .map(([, method, path]) => `${method.toUpperCase()} ${base}${path.replace(/:(\w+)/g, '{$1}')}`));
  for (const [path, item] of Object.entries(contract.paths))
    for (const method of Object.keys(item)) assert.ok(express.includes(`${method.toUpperCase()} ${path}`), `${method} ${path} has no handler`);
  // Reverse direction: every handler Kong publishes must be in the contract.
  const contracted = new Set(Object.entries(contract.paths).flatMap(([path, item]) => Object.keys(item).map((m) => `${m.toUpperCase()} ${path}`)));
  for (const entry of express) {
    const [method, path] = entry.split(' ');
    if (owners(path.replace(/\{[^}]+\}/g, id), method).includes('tenant-management-service'))
      assert.ok(contracted.has(entry), `${entry} is published by Kong but missing from the contract`);
  }
  const adminIndex = read('services/tenant-service/routes/admin/index.route.ts');
  assert.match(adminIndex, /router\.use\(verifyOrigin, verifyToken, verifyCsrf\)/);
  for (const name of ['tenantRoutes', 'membershipRoutes', 'courseRoutes'])
    assert.match(adminIndex, new RegExp(`router\\.use\\("/tenant", ${name}\\)`));
});
