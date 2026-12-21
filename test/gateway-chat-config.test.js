const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { once } = require('node:events');
const YAML = require('yaml');
const read = (path) => readFileSync(path, 'utf8');
const kong = YAML.parse(read('infrastructure/gateway/kong/kong.yml'));
const service = kong.services.find((item) => item.name === 'chat-public-service');

test('Chat Gateway exposes exactly the existing public operations over HTTPS without retries', () => {
  assert.equal(service.host, 'chat-service');
  assert.equal(service.port, 8000);
  assert.equal(service.protocol, 'http');
  assert.equal(service.retries, 0);
  assert.equal(service.connect_timeout, 3000);
  assert.equal(service.read_timeout, 90000);
  assert.equal(service.write_timeout, 10000);
  assert.equal(service.plugins, undefined, 'Existing Chat authorization remains authoritative');
  assert.equal(service.routes.length, 5);
  const operations = [
    ['/api/v1/courses/ABCDEF0123456789abcdef01/chat', ['POST', 'OPTIONS']],
    ['/api/v1/conversations', ['GET', 'OPTIONS']],
    ['/api/v1/conversations/conv-1', ['GET', 'DELETE', 'OPTIONS']],
    ['/api/v1/messages/msg-1/feedback', ['POST', 'OPTIONS']],
    ['/api/v1/feedback', ['POST', 'OPTIONS']]
  ];
  const matches = (path, method) => service.routes.filter((route) => route.methods.includes(method)
    && route.paths.some((pattern) => new RegExp('^' + pattern.slice(1)).test(path)));
  for (const route of service.routes) {
    assert.deepEqual(route.protocols, ['https']);
    assert.equal(route.strip_path, false);
    assert.equal(route.path_handling, 'v0');
    assert.equal(route.plugins, undefined);
    assert.ok(route.paths.every((path) => path.startsWith('~/') && path.endsWith('$')));
  }
  for (const [path, methods] of operations) {
    for (const method of ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
      assert.equal(matches(path, method).length, methods.includes(method) ? 1 : 0, method + ' ' + path);
    }
  }
  // Invalid identifiers still reach the existing backend validators instead of changing error semantics.
  assert.equal(matches('/api/v1/courses/not-an-object-id/chat', 'POST').length, 1);
  for (const path of ['/api/v1/internal/llm/generate', '/api/v1/personal-documents/chat',
    '/api/v1/chat', '/api/v1/conversations/', '/api/v1/conversations/a/extra',
    '/api/v1/messages/a/feedback/extra', '/prefix/api/v1/feedback', '/api/v1/feedback/',
    '/api/v1/courses/a/chat/extra', '/health', '/metrics', '/docs', '/openapi.json']) {
    for (const method of ['GET', 'POST', 'DELETE', 'OPTIONS']) assert.equal(matches(path, method).length, 0, path);
  }
  const spec = YAML.parse(read('contracts/openapi/chat.yaml'));
  for (const [path, method] of [
    ['/courses/{courseId}/chat', 'post'], ['/conversations', 'get'],
    ['/conversations/{conversationId}', 'get'], ['/conversations/{conversationId}', 'delete'],
    ['/messages/{messageId}/feedback', 'post'], ['/feedback', 'post']
  ]) assert.ok(spec.paths[path]?.[method], method + ' ' + path + ' must already exist in OpenAPI');
});

test('Chat transport probe is isolated and exercised by the Docker Gateway CI', () => {
  const fixture = YAML.parse(read('infrastructure/gateway/test/compose.yaml'));
  const probe = fixture.services['chat-route-probe'];
  assert.equal(probe.image, fixture.services['auth-service'].image);
  assert.equal(probe.ports, undefined);
  assert.equal(probe.build, undefined);
  assert.deepEqual(probe.profiles, ['test']);
  assert.deepEqual(probe.networks.edge.aliases, ['chat-service']);
  assert.equal(probe.networks.edge.ipv4_address, '${GATEWAY_TEST_CHAT_PROBE_IP}');
  const edgeAddresses = Object.values(fixture.services).filter((item) => item.networks?.edge)
    .map((item) => item.networks.edge.ipv4_address);
  assert.ok(edgeAddresses.every(Boolean), 'Every edge container needs an explicit IP before startup');
  assert.equal(new Set(edgeAddresses).size, edgeAddresses.length, 'Edge service IPs must be distinct');
  assert.match(read('scripts/gateway-auth.mjs'), /GATEWAY_TEST_CHAT_PROBE_IP: networkPrefix \+ "\.8"/);
  assert.deepEqual(Object.keys(probe.networks), ['edge']);
  assert.equal(probe.environment.GATEWAY_TEST_NODE, '1');
  assert.equal(probe.environment.GATEWAY_TEST_CONTROL_TOKEN, '${GATEWAY_TEST_CONTROL_TOKEN}');
  assert.ok(probe.volumes.includes('../../../test:/app/test:ro'));
  assert.match(read('scripts/gateway-auth.mjs'), /try \{ phase\("chat-routing", "gateway-chat.e2e.mjs"\); \}\s*finally \{ docker\(\["stop", "chat-route-probe"\]\); \}/);
  const workflow = YAML.parse(read('.github/workflows/gateway-auth.yml'));
  assert.ok(workflow.on.push.branches.includes('feat/duy-tam-chat-gateway-*'));
  assert.ok(workflow.jobs['gateway-auth'].steps.some((step) => step.run?.includes('test/gateway-chat-config.test.js')));
  assert.ok(workflow.jobs['gateway-auth'].steps.some((step) => step.run?.includes('npm run test:gateway-auth')));
});

test('private Chat transport probe fails closed, bounds bodies and records upstream attempts', async () => {
  const { createChatRouteProbe } = await import('./gateway-chat-route-probe.mjs');
  const key = 'synthetic-probe-control-credential-0001';
  assert.throws(() => createChatRouteProbe({ enabled: false, controlKey: key }), /isolated/);
  assert.throws(() => createChatRouteProbe({ enabled: true, controlKey: '' }), /isolated/);
  const server = createChatRouteProbe({ enabled: true, controlKey: key });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  const path = '/api/v1/courses/' + 'a'.repeat(24) + '/chat';
  const headers = { 'X-Gateway-Chat-Probe-Key': key, 'X-Chat-Probe-Attempt': 'fixture-1',
    'Cookie': 'tokenAdmin=synthetic-fixture', 'X-Tenant-ID': 'b'.repeat(24),
    'X-CSRF-Token': 'synthetic-csrf', 'Origin': 'https://kong:8443' };
  try {
    assert.equal((await fetch(base + '/ready')).status, 200);
    assert.equal((await fetch(base + path, { method: 'POST' })).status, 403);
    assert.equal((await fetch(base + '/api/v1/internal/llm/generate', { method: 'POST', headers })).status, 404);
    for (const [index, status] of [401, 403, 409, 429, 503].entries()) {
      const response = await fetch(base + path + '?raw=one%2Btwo', { method: 'POST',
        headers: { ...headers, 'X-Chat-Probe-Status': String(status) }, body: '{"message":"fixture"}' });
      assert.equal(response.status, status);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      if (status === 429) assert.equal(response.headers.get('retry-after'), '7');
      const body = await response.json();
      assert.equal(body.attempts, index + 1);
      assert.equal(body.target, path + '?raw=one%2Btwo');
      assert.equal(body.rawBody, '{"message":"fixture"}');
      assert.equal(body.headers.cookie, headers.Cookie);
      assert.equal(body.headers['x-csrf-token'], headers['X-CSRF-Token']);
      assert.ok(!JSON.stringify(body).includes(key));
    }
    assert.equal((await fetch(base + path, { method: 'POST', headers, body: 'x'.repeat(262145) })).status, 413);
    assert.equal((await fetch(base + path, { method: 'POST', headers: { ...headers, 'X-Chat-Probe-Status': '301' } })).status, 400);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});
