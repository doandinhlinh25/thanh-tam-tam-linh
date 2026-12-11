const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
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
  assert.equal(contract['x-gateway-publication'], 'pending-pr-2b');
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
