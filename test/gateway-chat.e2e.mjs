import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { requestGateway } from './helpers/gateway-https-client.mjs';

// Actual Kong + a private transport probe. Business/session authorization is tested separately.
if (process.env.GATEWAY_TEST_NODE !== '1' || !process.env.GATEWAY_TEST_CONTROL_TOKEN) {
  throw new Error('Run Chat Gateway checks only in the isolated Docker fixture');
}
const course = 'a'.repeat(24);
const operations = [
  ['POST', `/api/v1/courses/${course}/chat`],
  ['GET', '/api/v1/conversations?courseId=' + course + '&limit=5&cursor=conv-1'],
  ['GET', '/api/v1/conversations/conv-1'],
  ['DELETE', '/api/v1/conversations/conv-1'],
  ['POST', '/api/v1/messages/msg-1/feedback'],
  ['POST', '/api/v1/feedback']
];
const session = { cookie: 'tokenAdmin=chat-route-fixture', csrfToken: 'chat-route-fixture-csrf' };
const headers = { 'X-Gateway-Chat-Probe-Key': process.env.GATEWAY_TEST_CONTROL_TOKEN,
  'X-Tenant-ID': 'b'.repeat(24), 'Idempotency-Key': randomUUID(), 'X-Request-ID': randomUUID() };
async function call(method, path, options = {}) {
  return requestGateway(path, { method, session, ...options,
    headers: { ...headers, 'X-Chat-Probe-Attempt': randomUUID(), ...options.headers } });
}
for (const [method, path] of operations) {
  const body = method === 'POST' ? { message: 'Transport fixture', rating: 'positive' } : undefined;
  const response = await call(method, path, { body });
  assert.equal(response.status, 200, method + ' ' + path);
  assert.equal(response.headers['x-chat-route-probe'], 'transport-only');
  assert.equal(response.body.method, method);
  assert.equal(response.body.target, path);
  assert.equal(response.body.rawBody, body === undefined ? '' : JSON.stringify(body));
  assert.equal(response.body.attempts, 1);
  for (const [key, value] of Object.entries({ cookie: session.cookie, origin: 'https://kong:8443',
    'x-csrf-token': session.csrfToken, 'x-tenant-id': headers['X-Tenant-ID'],
    'idempotency-key': headers['Idempotency-Key'], 'x-request-id': headers['X-Request-ID'] })) {
    assert.equal(response.body.headers[key], value, key);
  }
  const preflight = await call('OPTIONS', path, { headers: { 'Access-Control-Request-Method': method,
    'Access-Control-Request-Headers': 'content-type,x-tenant-id,x-csrf-token,idempotency-key' } });
  assert.equal(preflight.status, 200);
  assert.equal(preflight.body.method, 'OPTIONS');
  // HTTPS-only routes must never reach the upstream over HTTP.
  const insecure = await call(method, path, { http: true, rawStatuses: [426] });
  assert.ok([404, 426].includes(insecure.status));
  assert.equal(insecure.headers['x-chat-route-probe'], undefined);
}
for (const status of [400, 401, 403, 404, 409, 422, 429, 500, 502, 503, 504]) {
  const attempt = randomUUID();
  const response = await call('POST', `/api/v1/courses/${course}/chat`, {
    body: { message: 'Transport failure fixture' }, headers: { 'X-Chat-Probe-Status': String(status),
      'X-Chat-Probe-Attempt': attempt } });
  assert.equal(response.status, status);
  assert.equal(response.body.attempts, 1, 'Mutation must not be retried');
  assert.equal(response.headers['cache-control'], 'no-store');
  if (status === 429) assert.equal(response.headers['retry-after'], '7');
  // Reuse the counter to detect upstream calls hidden by gateway retry handling.
  const next = await call('POST', `/api/v1/courses/${course}/chat`, {
    headers: { 'X-Chat-Probe-Attempt': attempt } });
  assert.equal(next.body.attempts, 2);
}
for (const [method, path] of [
  ['GET', `/api/v1/courses/${course}/chat`], ['POST', '/api/v1/conversations'],
  ['PATCH', '/api/v1/conversations/conv-1'], ['GET', '/api/v1/messages/msg-1/feedback'],
  ['GET', '/api/v1/feedback'], ['POST', '/api/v1/personal-documents/chat'],
  ['POST', '/api/v1/internal/llm/generate'], ['GET', '/api/v1/health'], ['GET', '/metrics'],
  ['GET', '/docs'], ['GET', '/openapi.json'], ['POST', '/api/v1/chat'],
  ['POST', `/api/v1/courses/${course}/chat/extra`], ['GET', '/api/v1/conversations/conv-1/extra']
]) {
  const response = await call(method, path);
  assert.equal(response.status, 404, method + ' ' + path);
  assert.equal(response.headers['x-chat-route-probe'], undefined, 'Private or unsupported path forwarded');
}
console.log('PASS: real Kong TLS Chat transport routing; not full Chat/LLM business E2E');
