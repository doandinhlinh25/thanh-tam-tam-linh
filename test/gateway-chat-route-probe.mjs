import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// Private transport fixture. This does not authenticate users or implement Chat.
export function createChatRouteProbe({ enabled, controlKey }) {
  if (!enabled || typeof controlKey !== 'string' || controlKey.length < 32) {
    throw new Error('Chat route probe requires an isolated test flag and control key');
  }
  const attempts = new Map();
  return createServer((req, res) => {
    const send = (status, body, headers = {}) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store',
        'X-Chat-Route-Probe': 'transport-only', ...headers });
      res.end(JSON.stringify(body));
    };
    if (req.url === '/ready' && req.method === 'GET') return send(200, { ready: true });
    if (req.headers['x-gateway-chat-probe-key'] !== controlKey) return send(403, { error: 'Probe control required' });
    const path = req.url.split('?')[0];
    const methods = /^\/api\/v1\/courses\/[^/]+\/chat$/.test(path)
      || /^\/api\/v1\/messages\/[^/]+\/feedback$/.test(path) || path === '/api/v1/feedback'
      ? ['POST', 'OPTIONS'] : path === '/api/v1/conversations' ? ['GET', 'OPTIONS']
        : /^\/api\/v1\/conversations\/[^/]+$/.test(path) ? ['GET', 'DELETE', 'OPTIONS'] : [];
    if (!methods.includes(req.method)) return send(404, { error: 'Unknown probe operation' });
    const attempt = req.headers['x-chat-probe-attempt'];
    if (typeof attempt !== 'string' || !/^[a-zA-Z0-9-]{1,64}$/.test(attempt)) return send(400, { error: 'Probe attempt required' });
    if (!attempts.has(attempt) && attempts.size >= 512) return send(503, { error: 'Probe capacity reached' });
    const count = (attempts.get(attempt) ?? 0) + 1;
    attempts.set(attempt, count);
    const status = Number(req.headers['x-chat-probe-status'] ?? 200);
    if (![200, 201, 400, 401, 403, 404, 409, 422, 429, 500, 502, 503, 504].includes(status)) {
      return send(400, { error: 'Unsupported probe status' });
    }
    const chunks = []; let size = 0; let tooLarge = false;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 262144) {
        if (!tooLarge) { tooLarge = true; send(413, { error: 'Probe body limit' }); }
        return;
      }
      chunks.push(chunk);
    });
    req.on('error', () => { if (!res.writableEnded) send(400, { error: 'Probe request interrupted' }); });
    req.on('end', () => {
      if (tooLarge) return;
      // Only allowlisted synthetic fixture fields; never return the control credential.
      const headers = {};
      for (const key of ['cookie', 'origin', 'x-tenant-id', 'x-csrf-token', 'idempotency-key', 'x-request-id', 'content-type']) {
        if (req.headers[key] !== undefined) headers[key] = req.headers[key];
      }
      send(status, { method: req.method, target: req.url, rawBody: Buffer.concat(chunks).toString('utf8'),
        headers, attempts: count }, status === 429 ? { 'Retry-After': '7' } : {});
    });
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    createChatRouteProbe({ enabled: process.env.GATEWAY_TEST_NODE === '1',
      controlKey: process.env.GATEWAY_TEST_CONTROL_TOKEN }).listen(8000, '0.0.0.0');
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
