import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import mongoose from 'mongoose';
import { readFileSync } from 'node:fs';
import { connect } from 'node:net';
import YAML from 'yaml';
import argon2 from 'argon2';
import { requestGateway as send } from './helpers/gateway-https-client.mjs';

assert.equal(process.env.GATEWAY_TEST_NODE, '1', 'Fixture runner only');
const { assertResponse } = createRequire(import.meta.url)('./helpers/tenant-course-contract.cjs');
const mode = process.argv[2];
const origin = 'https://kong:8443';
const id = (number) => new mongoose.Types.ObjectId(number.toString(16).padStart(24, '0'));
const tenantA = id(0xa100), tenantB = id(0xb100), inactive = id(0xa200);
const course = { active: id(0xc100), hidden: id(0xc200), draft: id(0xc300), archived: id(0xc400), other: id(0xc500), deleted: id(0xc600) };
const names = ['owner', 'admin', 'lecturer', 'student', 'outsider', 'platform', 'empty'];
const users = Object.fromEntries(names.map((name, index) => [name, id(0x1100 + index)]));
const email = (name) => 'tenant-gateway-' + name + '@example.com';
const password = process.env.GATEWAY_TEST_PASSWORD;
const privateCanary = 'gateway-private-field-canary';
const sessions = {};
let auth, tenant;
const paths = ['/api/v1/tenants', `/api/v1/tenants/${tenantA}`, `/api/v1/tenants/${tenantA}/courses`, `/api/v1/tenants/${tenantA}/courses/${course.active}`];
const schemas = ['TenantList', 'TenantDetail', 'CourseList', 'CourseDetail'];
function safeHeaders(result) {
  assert.equal(result.headers['cache-control'], 'no-store', 'Tenant reads must be no-store');
  assert.equal(result.headers['set-cookie'], undefined, 'Tenant must not issue or clear session cookies');
  assert.equal(result.raw.includes(privateCanary), false, 'Private projection leak');
}
function success(result, schema) {
  assert.equal(result.status, 200, schema + ' status');
  assertResponse(result.body, schema); safeHeaders(result);
  return result.body.data;
}
function failure(result, status, code) {
  assert.equal(result.status, status, 'Expected ' + code + ' status');
  assertResponse(result.body, 'Failure');
  assert.equal(result.body.error.errorCode, code,
    'Expected public error category, received ' + String(result.body?.error?.errorCode));
  safeHeaders(result);
}
async function login(name) {
  const result = await send('/api/v1/auth/login', { method: 'POST', body: { email: email(name), password } });
  assert.equal(result.status, 200, 'Real Auth login must succeed');
  const cookie = result.headers['set-cookie']?.[0];
  assert.ok(cookie && result.body.csrfToken, 'Real cookie and CSRF required');
  for (const pattern of [/HttpOnly/i, /Secure/i, /SameSite=Strict/i, /Path=\//]) assert.match(cookie, pattern);
  sessions[name] = { cookie: cookie.split(';')[0], csrfToken: result.body.csrfToken };
  return sessions[name];
}
const read = (path, name = 'student', options = {}) => send(path, { session: sessions[name], ...options });

/** Read the isolated fixture stream length without exposing its credential. */
function streamLength() {
  return new Promise((resolve, reject) => {
    const socket = connect(6379, 'redis');
    const auth = process.env.D03_OPERATOR_PASSWORD
      ? ['AUTH', 'operator', process.env.D03_OPERATOR_PASSWORD] : ['AUTH', process.env.DOCUMENT_REDIS_PASSWORD];
    const commands = ['XLEN', 'document-ingestion'];
    const resp = (parts) => '*' + parts.length + '\r\n' + parts.map((part) => '$' + Buffer.byteLength(part) + '\r\n' + part + '\r\n').join('');
    let response = '';
    socket.setTimeout(5000, () => socket.destroy(new Error('Redis timeout')));
    socket.on('error', reject);
    socket.on('connect', () => socket.write(resp(auth) + resp(commands)));
    socket.on('data', (chunk) => {
      response += chunk.toString();
      if (response.includes('\r\n:')) {
        socket.end();
        const match = response.match(/^\+OK\r\n:(\d+)\r\n/);
        if (match) resolve(Number(match[1])); else reject(new Error('Invalid Redis response'));
      } else if (response.includes('-ERR') || response.includes('-NOAUTH')) {
        socket.end(); reject(new Error('Redis command failed'));
      }
    });
  });
}

async function uploadAuthorization() {
  const documentDb = await mongoose.createConnection(process.env.DOCUMENT_MONGODB_URI, { serverSelectionTimeoutMS: 5000 }).asPromise();
  const path = '/api/v1/courses/' + course.active + '/documents';
  const boundary = 'gateway-pdf-boundary';
  const pdf = Buffer.from('%PDF-1.4\nGateway fixture\n%%EOF\n');
  const rawBody = Buffer.concat([Buffer.from('--' + boundary + '\r\nContent-Disposition: form-data; name="file"; filename="test.pdf"\r\nContent-Type: application/pdf\r\n\r\n'), pdf, Buffer.from('\r\n--' + boundary + '--\r\n')]);
  const headers = { 'Content-Type': 'multipart/form-data; boundary=' + boundary, 'Idempotency-Key': 'gateway-upload-test' };
  const upload = (name, overrides = {}) => send(path, { method: 'POST', rawBody, session: sessions[name], headers: { ...headers, ...overrides } });
  const count = () => documentDb.collection('documents').countDocuments({});
  try {
    for (const name of ['owner', 'student', 'outsider']) await login(name);
    for (let attempt = 0; attempt < 90; attempt++) {
      const ready = await fetch('http://document-service:8080/health/ready').catch(() => null);
      if (ready?.ok) break;
      if (attempt === 89) throw new Error('Document readiness timeout');
      await new Promise((done) => setTimeout(done, 2000));
    }
    const before = [await count(), await streamLength()];
    assert.equal((await upload()).status, 401);
    assert.equal((await send(path, { method: 'POST', rawBody, headers, session: { cookie: 'tokenAdmin=invalid', csrfToken: 'invalid' } })).status, 401);
    assert.equal((await upload('student', { 'X-User-Id': String(users.owner), 'X-Role': 'tenant_owner', 'X-Tenant-Id': String(tenantA), 'X-Authorization-Facts': 'allow' })).status, 403);
    assert.equal((await upload('outsider')).status, 403);
    assert.equal((await upload('owner', { Origin: 'https://evil.example' })).status, 403);
    assert.equal((await send(path, { method: 'POST', rawBody, headers, session: { cookie: sessions.owner.cookie, csrfToken: 'invalid' } })).status, 403);
    const missing = await send(path, { method: 'POST', rawBody, session: { cookie: sessions.owner.cookie }, headers });
    assert.equal(missing.status, 403);
    const preflight = await send(path, { method: 'OPTIONS', headers: { 'Access-Control-Request-Method': 'POST' } });
    assert.equal(preflight.status, 204);
    assert.deepEqual([await count(), await streamLength()], before, 'Denied requests and preflight must have no side effects');
    const accepted = await upload('owner');
    assert.equal(accepted.status, 202, 'Authorized multipart must reach Document');
    assert.equal(await count(), before[0] + 1);
    assert.equal(await streamLength(), before[1] + 1);
    assert.equal((await upload('owner')).status, 202);
    assert.equal(await count(), before[0] + 1);
    assert.equal((await send('/api/v1/auth/logout', { method: 'POST', session: sessions.owner })).status, 200);
    assert.equal((await upload('owner')).status, 401, 'Revoked session must not authorize upload');
    assert.deepEqual([await count(), await streamLength()], [before[0] + 1, before[1] + 1]);
  } finally { await documentDb.close(); }
}

async function uploadDependencyFailure() {
  await login('owner');
  const documentDb = await mongoose.createConnection(process.env.DOCUMENT_MONGODB_URI).asPromise();
  try {
    const count = await documentDb.collection('documents').countDocuments({});
    const events = await streamLength();
    const result = await send('/api/v1/courses/' + course.active + '/documents', {
      method: 'POST', session: sessions.owner, rawBody: Buffer.from('unforwarded'),
      headers: { 'Content-Type': 'application/octet-stream' }, rawStatuses: [502, 503, 504]
    });
    assert.equal(result.status, 503);
    assert.equal(await documentDb.collection('documents').countDocuments({}), count);
    assert.equal(await streamLength(), events);
  } finally { await documentDb.close(); }
}

async function uploadFaults() {
  await login('owner');
  const documentDb = await mongoose.createConnection(process.env.DOCUMENT_MONGODB_URI).asPromise();
  const original = YAML.parse(readFileSync('/run/production-kong.yml', 'utf8'));
  const reload = async (configuration) => {
    const response = await fetch('http://kong:8001/config', { method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ config: YAML.stringify(configuration) }),
      signal: AbortSignal.timeout(5000) });
    assert.ok(response.ok, 'Fixture reload failed');
    await new Promise((done) => setTimeout(done, 400));
  };
  try {
    const before = [await documentDb.collection('documents').countDocuments({}), await streamLength()];
    for (const [field, fault, status] of [
      ['tenant_url', 'malformed', 503], ['tenant_url', 'mismatch', 503], ['tenant_url', 'timeout', 503],
      ['opa_url', 'deny', 403], ['opa_url', 'malformed', 503], ['opa_url', 'undefined', 503], ['opa_url', 'timeout', 503]
    ]) {
      const config = structuredClone(original);
      const plugin = config.services.find((service) => service.name === 'document-operations-service')
        .routes.find((route) => route.name === 'course-document-upload').plugins[0].config;
      plugin[field] = 'http://fault:8080/upload-fault/' + fault;
      plugin.timeout = 300;
      await reload(config);
      const result = await send('/api/v1/courses/' + course.active + '/documents', {
        method: 'POST', session: sessions.owner, rawBody: Buffer.from('unforwarded'),
        headers: { 'Content-Type': 'application/octet-stream' }
      });
      assert.equal(result.status, status, field + ' ' + fault);
      assert.deepEqual([await documentDb.collection('documents').countDocuments({}), await streamLength()], before);
    }
  } finally { await reload(original); await documentDb.close(); }
}
async function preflights() {
  for (const path of paths) {
    const result = await send(path, { method: 'OPTIONS', headers: { 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'content-type,x-csrf-token' } });
    assert.equal(result.status, 204); assert.equal(result.raw, ''); safeHeaders(result);
    assert.equal(result.headers['access-control-allow-origin'], origin);
    assert.equal(result.headers['access-control-allow-credentials'], 'true');
    assert.equal(result.headers['access-control-allow-methods'], 'GET,HEAD,OPTIONS');
    const denied = await send(path, { method: 'OPTIONS', headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'GET' } });
    assert.equal(denied.status, 204); assert.equal(denied.raw, ''); safeHeaders(denied);
    assert.equal(denied.headers['access-control-allow-origin'], undefined);
  }
}
async function seed() {
  const hash = await argon2.hash(password);
  for (const name of names) await auth.collection('accounts-admin').updateOne({ _id: users[name] }, { $setOnInsert: {
    fullName: 'Gateway ' + name, email: email(name), password: hash, status: 'active', deleted: false,
    platformRole: name === 'platform' ? 'platform_admin' : 'user', authVersion: 0
  } }, { upsert: true });
  // Every row belongs exclusively to this unique fixture database/project.
  for (const collection of ['tenants', 'tenant_memberships', 'courses', 'lecturer_assignments', 'course_enrollments'])
    await tenant.collection(collection).deleteMany({});
  const now = new Date('2026-12-11T00:00:00Z');
  await tenant.collection('tenants').insertMany([
    { _id: tenantA, code: 'A', name: 'Tenant A', status: 'active' },
    { _id: tenantB, code: 'B', name: 'Tenant B', status: 'active' },
    { _id: inactive, code: 'I', name: 'Inactive', status: 'suspended' }
  ].map((row) => ({ ...row, deleted: false, createdAt: now, updatedAt: now, revision: 0, private: privateCanary })));
  await tenant.collection('tenant_memberships').insertMany([
    ...Object.entries({ owner: 'tenant_owner', admin: 'tenant_admin', lecturer: 'lecturer', student: 'student' })
      .map(([name, role]) => ({ tenantId: tenantA, userId: users[name], role })),
    { tenantId: tenantB, userId: users.outsider, role: 'tenant_owner' },
    { tenantId: tenantB, userId: users.student, role: 'lecturer' },
    { tenantId: inactive, userId: users.owner, role: 'tenant_owner' }
  ].map((row) => ({ ...row, status: 'active', deleted: false })));
  await tenant.collection('courses').insertMany(Object.entries(course).map(([kind, _id]) => ({ _id,
    tenantId: kind === 'other' ? tenantB : tenantA, code: kind.toUpperCase(), name: 'Course ' + kind,
    status: ['draft', 'archived'].includes(kind) ? kind : 'active', deleted: kind === 'deleted',
    createdAt: now, updatedAt: now, search: privateCanary, createdBy: users.owner, __v: 99 })));
  await tenant.collection('lecturer_assignments').insertMany(['active', 'draft', 'archived'].map((kind) =>
    ({ tenantId: tenantA, courseId: course[kind], userId: users.lecturer, assignedBy: users.owner })));
  await tenant.collection('course_enrollments').insertMany(['active', 'draft', 'archived'].map((kind) =>
    ({ tenantId: tenantA, courseId: course[kind], userId: users.student, status: 'active' })));
}
async function functional() {
  await seed();
  for (const [connection, forbidden] of [[auth, 'tenant_gateway'], [tenant, 'auth_gateway']]) {
    await assert.rejects(connection.getClient().db(forbidden).collection('tenants').findOne({}),
      (error) => error.code === 13, 'Runtime database user must not read another service database');
  }
  for (const name of names) await login(name);
  const list = success(await read(paths[0]), schemas[0]);
  assert.equal(list.pagination.total, 2);
  assert.deepEqual(Object.fromEntries(list.tenants.map((item) => [item.id, item.role])), { [tenantA]: 'student', [tenantB]: 'lecturer' });
  for (let index = 1; index < paths.length; index++) success(await read(paths[index]), schemas[index]);
  const uppercase = success(await read(`/api/v1/tenants/${String(tenantA).toUpperCase()}/courses/${String(course.active).toUpperCase()}`), 'CourseDetail');
  assert.equal(uppercase.course.id, String(course.active));
  for (const name of ['empty', 'platform']) assert.equal(success(await read(paths[0], name), 'TenantList').pagination.total, 0);
  for (const name of ['owner', 'admin', 'lecturer', 'student']) {
    const rows = success(await read(paths[2], name), 'CourseList');
    const expected = ['owner', 'admin'].includes(name) ? ['active', 'hidden', 'draft', 'archived'] : ['active'];
    assert.deepEqual(rows.courses.map((item) => item.id), expected.map((kind) => String(course[kind])).reverse());
    for (const kind of ['active', 'draft', 'archived', 'hidden', 'deleted']) {
      const result = await read(`/api/v1/tenants/${tenantA}/courses/${course[kind]}`, name);
      if (expected.includes(kind)) success(result, 'CourseDetail'); else failure(result, 404, 'RESOURCE_NOT_FOUND');
    }
  }
  for (const name of ['platform', 'outsider', 'empty']) for (const path of paths.slice(1)) failure(await read(path, name), 404, 'RESOURCE_NOT_FOUND');
  const absent = await read(`/api/v1/tenants/${tenantA}/courses/${id(0x9999)}`);
  failure(absent, 404, 'RESOURCE_NOT_FOUND');
  const cross = await read(`/api/v1/tenants/${tenantA}/courses/${course.other}`);
  failure(cross, 404, 'RESOURCE_NOT_FOUND'); assert.deepEqual(cross.body, absent.body);
  const spoof = await read(paths[2], 'empty', { headers: { 'X-User-Id': String(users.owner), 'X-Tenant-Id': String(tenantA), 'X-Role': 'tenant_owner', Authorization: 'Bearer browser-spoof' } });
  failure(spoof, 404, 'RESOURCE_NOT_FOUND');
  const paged = success(await read(paths[2] + '?page=2&limit=2', 'owner'), 'CourseList');
  assert.equal(paged.pagination.total, 4); assert.deepEqual(paged.courses.map((row) => row.id), [String(course.hidden), String(course.active)]);
  assert.equal(success(await read(paths[2] + '?page=9&limit=2', 'owner'), 'CourseList').courses.length, 0);
  assert.equal(success(await read(paths[2] + '?status=archived'), 'CourseList').pagination.total, 0);
  assert.equal(success(await read(paths[2] + '?search=active'), 'CourseList').pagination.total, 1);
  for (const search of ['%00', 'active%00', '%5B.%2A%5D%00'])
    assert.equal(success(await read(paths[2] + '?search=' + search), 'CourseList').pagination.total, 0);
  for (const suffix of ['?page=0', '?limit=101', '?page=1&page=2', '?userId=x', '?status[$ne]=draft', '?search=a&search=b'])
    failure(await read(paths[2] + suffix), 400, 'VALIDATION_FAILED');
}
async function httpBoundary() {
  await login('student'); await login('outsider');
  for (const [index, path] of paths.entries()) {
    const result = await read(path); success(result, schemas[index]);
    assert.equal(result.headers['access-control-allow-origin'], origin);
    assert.equal(result.headers['access-control-allow-credentials'], 'true');
    assert.equal(result.rawHeaders.filter((item, position) => position % 2 === 0 && item.toLowerCase() === 'access-control-allow-origin').length, 1);
    const validator = result.headers.etag || '*';
    success(await read(path, 'student', { headers: { 'If-None-Match': validator } }), schemas[index]);
    success(await read(path, 'student', { headers: { 'If-Modified-Since': 'Thu, 31 Dec 2099 00:00:00 GMT' } }), schemas[index]);
    for (const headers of [{}, { 'If-None-Match': validator }]) {
      const head = await read(path, 'student', { method: 'HEAD', headers });
      assert.equal(head.status, 200); assert.equal(head.raw, ''); safeHeaders(head);
      failure(await send(path, { headers }), 401, 'SESSION_INVALID');
      const anonHead = await send(path, { method: 'HEAD', headers });
      assert.equal(anonHead.status, 401); assert.equal(anonHead.raw, ''); safeHeaders(anonHead);
      if (index) {
        failure(await read(path, 'outsider', { headers }), 404, 'RESOURCE_NOT_FOUND');
        const deniedHead = await read(path, 'outsider', { method: 'HEAD', headers });
        assert.equal(deniedHead.status, 404); assert.equal(deniedHead.raw, ''); safeHeaders(deniedHead);
      }
    }
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      const denied = await read(path, 'student', { method, body: { userId: String(users.owner) } });
      assert.equal(denied.status, 404); assert.equal(denied.body.successful, undefined);
      assert.equal(denied.headers['x-kong-upstream-latency'], undefined, 'Write must not reach Tenant');
    }
    const plain = await send(path + (index === 0 ? '?page=1' : ''), { http: true, rawStatuses: [426] });
    assert.equal(plain.status, 426); assert.equal(plain.headers['set-cookie'], undefined);
    const evil = await read(path, 'student', { headers: { Origin: 'https://evil.example' } });
    success(evil, schemas[index]); assert.equal(evil.headers['access-control-allow-origin'], undefined);
    failure(await read(path, 'student', { body: { userId: String(users.owner) } }), 400, 'VALIDATION_FAILED');
  }
  await preflights();
  for (const target of ['/api/v1/tenants/not-an-id', `/api/v1/tenants/${tenantA}/courses/not-an-id`, '/api/v1/tenants/%2F', '/api/v1/tenants/%252F']) {
    failure(await read(target), 400, 'VALIDATION_FAILED');
    failure(await send(target), 401, 'SESSION_INVALID');
  }
  const privateTargets = ['/internal/auth/introspect', '/admin/tenant', '/health/ready', '/prefix/api/v1/tenants',
    '/API/v1/tenants', '/api/v1/tenants/', '/api/v1/tenants/./', '/api/v1/tenants/x/..', '/api/v1/tenants/%2e/..', paths[3] + '/extra', paths[2] + '/',
    '/api/v1/tenants/%2e%2e/%2e%2e/%2e%2e/internal/auth/introspect',
    '/api/v1/tenants/../../../internal/auth/introspect', '/api/v1/tenants/%252e%252e/internal/auth/introspect'];
  for (const target of privateTargets) {
    const result = await read(target); assert.equal(result.status, 404, 'Private/unlisted raw target: ' + target);
    assert.equal(result.headers['set-cookie'], undefined); assert.equal(result.body?.successful, undefined);
    assert.equal(result.headers['x-kong-upstream-latency'], undefined, 'Private target must not reach upstream');
  }
  // Kong may normalize dot/duplicate slash aliases. They must retain public ACL.
  for (const target of ['/api/v1//tenants']) {
    const anonymous = await send(target); assert.equal(anonymous.status, 401, 'Normalized public alias must authenticate: ' + target);
    success(await read(target), 'TenantList');
  }
  const malformed = await read('/api/v1/tenants/%zz', 'student', { rawStatuses: [400] });
  assert.equal(malformed.status, 400);
  const encodedScope = await read(`/api/v1/tenants/${tenantA}/courses/../courses/${course.other}`);
  failure(encodedScope, 404, 'RESOURCE_NOT_FOUND');
  const invalidHead = await read('/api/v1/tenants/not-an-id', 'student', { method: 'HEAD' });
  assert.equal(invalidHead.status, 400); assert.equal(invalidHead.raw, ''); safeHeaders(invalidHead);
  const dashboard = await read(`/api/v1/tenants/${tenantA}/dashboard`);
  assert.equal(dashboard.status, 403); assert.equal(dashboard.body.reasonCode, 'FEATURE_DISABLED');
  assert.equal((await read('/api/tenants/probe')).status, 403);
}
async function control(action, extra = {}) {
  const response = await fetch('http://tenant-auth-probe:8080/_fixture/control', { method: 'POST',
    headers: { Authorization: 'Bearer ' + process.env.GATEWAY_TEST_CONTROL_TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, ...extra }), signal: AbortSignal.timeout(3000) });
  assert.ok(response.ok, 'Internal fixture control'); return response.json();
}
async function authFaults() {
  await login('student');
  for (const [fault, code] of [['credential', 'AUTH_SERVICE_CREDENTIAL_INVALID'], ['malformed', 'AUTH_RESPONSE_INVALID'],
    ['disconnect', 'AUTH_SERVICE_UNAVAILABLE'], ['slow', 'AUTH_SERVICE_UNAVAILABLE']]) {
    await control('mode', { mode: fault });
    try {
      for (const path of paths) {
        failure(await read(path), 503, code);
        const head = await read(path, 'student', { method: 'HEAD' });
        assert.equal(head.status, 503); assert.equal(head.raw, ''); safeHeaders(head);
      }
      const before = await control('status'); await preflights(); const after = await control('status');
      assert.equal(after.count, before.count, 'Preflight must not introspect Auth');
      assert.equal((await read('/api/v1/auth/me')).status, 200, 'Auth remains healthy while Tenant dependency is faulty');
    } finally { await control('reset'); }
    success(await read(paths[3]), 'CourseDetail');
  }
}
async function dbFaults() {
  await login('student');
  for (const path of paths) {
    failure(await read(path), 503, 'DEPENDENCY_UNAVAILABLE');
    const head = await read(path, 'student', { method: 'HEAD' });
    assert.equal(head.status, 503); assert.equal(head.raw, ''); safeHeaders(head);
  }
  assert.equal((await read('/api/v1/auth/me')).status, 200, 'Tenant Mongo fault must not fail Auth');
  await preflights();
}
async function races() {
  await login('student'); await login('lecturer'); await login('admin'); await login('empty');
  const member = { tenantId: tenantA, userId: users.student };
  const enrollment = { tenantId: tenantA, courseId: course.active, userId: users.student };
  const assignment = { tenantId: tenantA, courseId: course.active, userId: users.lecturer };
  const adminMember = { tenantId: tenantA, userId: users.admin };
  const cases = [
    { name: 'student', change: () => tenant.collection('course_enrollments').updateOne(enrollment, { $set: { status: 'dropped' } }),
      restore: () => tenant.collection('course_enrollments').updateOne(enrollment, { $set: { status: 'active' } }) },
    { name: 'student', change: () => tenant.collection('tenant_memberships').updateOne(member, { $set: { status: 'revoked' } }),
      restore: () => tenant.collection('tenant_memberships').updateOne(member, { $set: { status: 'active' } }) },
    { name: 'lecturer', change: () => tenant.collection('lecturer_assignments').deleteOne(assignment),
      restore: () => tenant.collection('lecturer_assignments').insertOne({ ...assignment, assignedBy: users.owner }) },
    { name: 'admin', change: () => tenant.collection('tenant_memberships').updateOne(adminMember, { $set: { role: 'student' } }),
      restore: () => tenant.collection('tenant_memberships').updateOne(adminMember, { $set: { role: 'tenant_admin' } }) },
    { name: 'student', change: () => tenant.collection('tenants').updateOne({ _id: tenantA }, { $set: { status: 'suspended' } }),
      restore: () => tenant.collection('tenants').updateOne({ _id: tenantA }, { $set: { status: 'active' } }) }
  ];
  for (const scenario of cases) {
    await control('arm');
    const pending = read(paths[3], scenario.name); pending.catch(() => {});
    try {
      await barrier(); await scenario.change(); await control('release');
      failure(await pending, 404, 'RESOURCE_NOT_FOUND');
      failure(await read(paths[3], scenario.name), 404, 'RESOURCE_NOT_FOUND');
    } finally { await control('reset'); await pending.catch(() => {}); await scenario.restore(); }
    success(await read(paths[3], scenario.name), 'CourseDetail');
  }
  // Rows/count must also come from the final snapshot, not a stale initial list.
  await control('arm'); const pending = read(paths[0]); pending.catch(() => {});
  try {
    await barrier(); await tenant.collection('tenant_memberships').updateOne(member, { $set: { status: 'revoked' } });
    await control('release'); const result = success(await pending, 'TenantList');
    assert.equal(result.pagination.total, 1); assert.deepEqual(result.tenants.map((row) => row.id), [String(tenantB)]);
  } finally { await control('reset'); await pending.catch(() => {}); await tenant.collection('tenant_memberships').updateOne(member, { $set: { status: 'active' } }); }
  await control('arm'); const roleRead = read(paths[1]); roleRead.catch(() => {});
  try {
    await barrier(); await tenant.collection('tenant_memberships').updateOne(member, { $set: { role: 'lecturer' } });
    await control('release'); assert.equal(success(await roleRead, 'TenantDetail').tenant.role, 'lecturer');
  } finally { await control('reset'); await roleRead.catch(() => {}); await tenant.collection('tenant_memberships').updateOne(member, { $set: { role: 'student' } }); }
  await control('arm'); const revoked = read(paths[0], 'empty'); revoked.catch(() => {});
  try {
    await barrier();
    assert.equal((await read('/api/v1/auth/logout', 'empty', { method: 'POST', body: {} })).status, 200);
    await control('release'); failure(await revoked, 401, 'SESSION_INVALID');
    failure(await read(paths[0], 'empty'), 401, 'SESSION_INVALID');
  } finally { await control('reset'); await revoked.catch(() => {}); }
}
async function barrier() {
  const deadline = Date.now() + 2000;
  while (Date.now() < deadline) {
    if ((await control('status')).waiting) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('Second Auth introspection barrier not reached');
}
async function upstreamFaults() {
  sessions.student = await control('session');
  assert.ok(sessions.student?.cookie, 'Real saved session required');
  const original = YAML.parse(readFileSync('/run/production-kong.yml', 'utf8'));
  const reload = async (configuration) => {
    const result = await fetch('http://kong:8001/config', { method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ config: YAML.stringify(configuration) }),
      signal: AbortSignal.timeout(5000) });
    assert.ok(result.ok, 'Fixture DB-less reload must succeed');
    await new Promise((done) => setTimeout(done, 400));
  };
  try {
    const faulty = structuredClone(original);
    const upstream = faulty.services.find((item) => item.name === 'tenant-public-read-service');
    upstream.host = 'fault'; upstream.port = 65534;
    await reload(faulty);
    const refused = await read(paths[3], 'student', { rawStatuses: [502, 503] });
    assert.ok([502, 503].includes(refused.status)); assert.equal(refused.headers['set-cookie'], undefined);
    assert.equal(refused.body?.successful, undefined);
    const count = async () => (await fetch('http://fault:8080/stats', { signal: AbortSignal.timeout(3000) }).then((r) => r.json())).count;
    const before = await count(); upstream.port = 8080; await reload(faulty);
    const started = Date.now();
    const timedOut = await read(paths[3], 'student', { rawStatuses: [504] });
    assert.equal(timedOut.status, 504); assert.equal(timedOut.headers['set-cookie'], undefined);
    assert.equal(timedOut.body?.successful, undefined);
    assert.ok(Date.now() - started < 18000, 'Kong read timeout must remain bounded');
    assert.equal((await count()) - before, 1, 'Kong must not retry Tenant read');
    assert.equal((await read('/api/v1/auth/me')).status, 200);
  } finally { await reload(original); }
  success(await read(paths[3]), 'CourseDetail');
}
async function main() {
  auth = await mongoose.createConnection(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5000 }).asPromise();
  tenant = await mongoose.createConnection(process.env.TENANT_MONGODB_URI, { serverSelectionTimeoutMS: 5000 }).asPromise();
  await auth.collection('rate_limits').deleteMany({});
  if (mode === 'upload-authorization') await uploadAuthorization();
  else if (mode === 'upload-faults') await uploadFaults();
  else if (mode === 'upload-dependency-failure') await uploadDependencyFailure();
  else if (mode === 'tenant-functional') await functional();
  else if (mode === 'tenant-http') await httpBoundary();
  else if (mode === 'tenant-auth-faults') await authFaults();
  else if (mode === 'tenant-upstream-faults') await upstreamFaults();
  else if (mode === 'tenant-races') await races();
  else if (mode === 'tenant-db-faults') await dbFaults();
  else if (mode === 'tenant-opa-down') {
    await login('student'); success(await read(paths[3]), 'CourseDetail');
    await login('empty'); failure(await read(paths[3], 'empty'), 404, 'RESOURCE_NOT_FOUND');
    assert.equal((await read('/api/tenants/probe')).status, 503);
  } else if (mode === 'tenant-save-session') {
    await login('student'); await control('save-session', { session: sessions.student });
  } else if (['tenant-auth-down', 'tenant-upstream-down', 'tenant-recovery', 'tenant-upstream-timeout'].includes(mode)) {
    // Keep an actual Auth-issued session only in the authenticated fixture probe's memory.
    sessions.student = await control('session');
    assert.ok(sessions.student?.cookie, 'Real saved session required');
    if (mode === 'tenant-auth-down') { failure(await read(paths[3]), 503, 'AUTH_SERVICE_UNAVAILABLE'); await preflights(); }
    else if (mode === 'tenant-recovery') success(await read(paths[3]), 'CourseDetail');
    else {
      const result = await read(paths[3], 'student', { rawStatuses: [502, 503, 504] });
      assert.ok((mode === 'tenant-upstream-timeout' ? [504] : [502, 503, 504]).includes(result.status), 'Kong upstream error category');
      assert.equal(result.headers['set-cookie'], undefined); assert.equal(result.body?.successful, undefined);
      assert.equal((await read('/api/v1/auth/me')).status, 200);
    }
  } else throw new Error('Unknown Tenant gateway phase');
  console.log('PASS ' + mode);
}
main().catch((error) => {
  console.error('FAIL ' + mode + ': ' + error.message.split('\n')[0]); process.exitCode = 1;
}).finally(async () => { await auth?.close(); await tenant?.close(); });
