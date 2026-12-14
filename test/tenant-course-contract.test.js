const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { spawnSync, execFileSync } = require('node:child_process');
const { resolve } = require('node:path');
const YAML = require('yaml');
const { contract, reference, assertResponse } = require('./helpers/tenant-course-contract.cjs');

test('public Tenant/course contract has four read-only shapes with HEAD and anonymous preflight', () => {
  assert.equal(contract.openapi, '3.0.3');
  assert.deepEqual(Object.keys(contract.paths), ['/api/v1/tenants', '/api/v1/tenants/{tenantId}',
    '/api/v1/tenants/{tenantId}/courses', '/api/v1/tenants/{tenantId}/courses/{courseId}']);
  for (const path of Object.values(contract.paths)) {
    assert.ok(path.get && path.head && path.options);
    assert.equal(path.post, undefined);
    assert.deepEqual(path.options.security, []);
    for (const response of Object.values(path.head.responses)) assert.equal(response.content, undefined);
  }
  assert.equal(contract.components.securitySchemes.sessionCookie.name, 'tokenAdmin');
  assert.equal(contract['x-gateway-publication'], 'configured-pr-2b');
});
test('every checked-in reference resolves and examples conform to explicit public schemas', () => {
  function visit(value) {
    if (!value || typeof value !== 'object') return;
    if (value.$ref) reference(value.$ref);
    Object.values(value).forEach(visit);
  }
  visit(contract);
  const examples = JSON.parse(readFileSync('contracts/examples/tenant-course.v1.json', 'utf8'));
  for (const example of examples) assertResponse(example.body, example.schema);
  const tenant = examples[1].body;
  assert.throws(() => assertResponse({ ...tenant, raw: true }, 'TenantDetail'));
  assert.throws(() => assertResponse({ ...tenant, data: { tenant: { ...tenant.data.tenant, quota: {} } } }, 'TenantDetail'));
});

test('npm test discovers public boundary, Mongo and real-service suites in sequence', () => {
  const { scripts } = JSON.parse(readFileSync('package.json', 'utf8'));
  assert.ok(scripts.test.split(' && ').includes('npm run test:tenant-course'));
  const suites = scripts['test:tenant-course'].split(' && ');
  assert.equal(suites.length, 3);
  for (const [index, file] of ['services/tenant-service/test/public-tenant-course.test.ts',
    'services/tenant-service/test/public-tenant-course.integration.test.ts', 'test/tenant-course.integration.ts'].entries()) {
    assert.equal(suites[index], 'node --import tsx --test --test-concurrency=1 ' + file);
    assert.ok(readFileSync(file, 'utf8').length > 0);
  }
});

test('actual CI scope script accepts public-read files and rejects unrelated Tenant changes', () => {
  const workflow = YAML.parse(readFileSync('.github/workflows/auth-features.yml', 'utf8'));
  const steps = workflow.jobs['auth-features'].steps;
  assert.equal(workflow.defaults.run.shell, 'bash');
  assert.ok(steps.some((step) => step.run?.startsWith('npm test ')));
  const script = steps.find((step) => step.name === 'Enforce Auth and Actor dependency scope').run;
  const bash = process.platform === 'win32'
    ? resolve(execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim(), '../../../bin/bash.exe') : 'bash';
  const syntax = spawnSync(bash, ['-n'], { input: script, encoding: 'utf8' });
  assert.ifError(syntax.error); assert.equal(syntax.status, 0, syntax.stderr);
  const source = 'git diff --name-only origin/main...HEAD';
  assert.ok(script.includes(source));
  // Change only the file-list source; execute the workflow's real case/default logic.
  const fixtureScript = script.replace(source, 'printf \'%s\\n\' "$TENANT_COURSE_SCOPE_FILES"');
  const check = (files) => spawnSync(bash, ['--noprofile', '--norc', '-e', '-o', 'pipefail', '-c', fixtureScript], {
    env: { ...process.env, TENANT_COURSE_SCOPE_FILES: files.join('\n') }, encoding: 'utf8'
  });
  const accepted = check([
    'test/gateway-tenant-course-config.test.js', 'test/gateway-tenant-course.e2e.mjs',
    'test/gateway-tenant-course-auth-probe.mjs', 'test/helpers/gateway-https-client.mjs', 'infrastructure/gateway/test/mongo-fault.js',
    'contracts/openapi/tenant-course.v1.yaml', 'contracts/examples/tenant-course.v1.json',
    'test/tenant-course-contract.test.js', 'test/helpers/tenant-course-contract.cjs', 'test/tenant-course.integration.ts',
    'services/tenant-service/configs/public-tenant-course.config.ts',
    'services/tenant-service/controllers/public-tenant-course.controller.ts',
    'services/tenant-service/dto/request/public-tenant-course.request.ts',
    'services/tenant-service/dto/response/public-tenant-course.response.ts',
    'services/tenant-service/exceptions/public-tenant-course.exception.ts',
    'services/tenant-service/helpers/public-tenant-course.helper.ts',
    'services/tenant-service/middlewares/public-tenant-course.middleware.ts',
    'services/tenant-service/repositories/public-tenant-course.repository.ts',
    'services/tenant-service/routes/public-tenant-course.route.ts',
    'services/tenant-service/services/public-tenant-course.service.ts',
    'services/tenant-service/test/public-tenant-course.test.ts',
    'services/tenant-service/test/public-tenant-course.integration.test.ts'
  ]);
  assert.ifError(accepted.error); assert.equal(accepted.status, 0, accepted.stdout + accepted.stderr);
  for (const file of ['services/tenant-service/routes/unrelated.route.ts',
    'services/tenant-service/models/course.model.ts', 'services/tenant-service/services/public-tenant-course-extra.ts', 'infrastructure/gateway/test/unrelated.js', 'infrastructure/gateway/opa/policies/authz.rego', 'unknown/package.json']) {
    const rejected = check([file]);
    assert.ifError(rejected.error); assert.equal(rejected.status, 1);
    assert.match(rejected.stdout, /Outside dependency scope:/);
  }
});
