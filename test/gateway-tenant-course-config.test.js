const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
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
