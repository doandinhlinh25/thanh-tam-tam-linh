import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import assert from 'node:assert/strict';
assert.equal(process.env.GATEWAY_TEST_NODE, '1', 'Fixture only');
const key = process.env.GATEWAY_TEST_CONTROL_TOKEN;
assert.ok(key?.length >= 32);
let mode = 'normal', count = 0, armed = false, waiting = false, release, savedSession;
const modes = ['normal', 'credential', 'malformed', 'disconnect', 'slow'];
function reset() {
  release?.(); release = undefined; armed = false; waiting = false; count = 0; mode = 'normal';
}
const server = createServer(async (req, res) => {
  const timer = setTimeout(() => { req.destroy(); res.destroy(); }, 6000);
  res.once('close', () => clearTimeout(timer));
  try {
    if (req.url === '/_fixture/control') {
      const supplied = Buffer.from(req.headers.authorization || '');
      const expected = Buffer.from('Bearer ' + key);
      if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) { res.writeHead(403).end(); return; }
      const chunks = []; let bytes = 0;
      for await (const chunk of req) { bytes += chunk.length; if (bytes > 4096) throw new Error(); chunks.push(chunk); }
      const command = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {};
      if (command.action === 'reset') reset();
      else if (command.action === 'mode' && modes.includes(command.mode)) { reset(); mode = command.mode; }
      else if (command.action === 'arm') { reset(); armed = true; }
      else if (command.action === 'save-session' && typeof command.session?.cookie === 'string' && command.session.cookie.length < 8192) savedSession = command.session;
      else if (command.action === 'session') {
        res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(savedSession || null)); return;
      }
      else if (command.action === 'release') { release?.(); release = undefined; waiting = false; }
      else if (command.action !== 'status') { res.writeHead(400).end(); return; }
      res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ mode, count, waiting })); return;
    }
    if (!['/internal/auth/introspect', '/health/ready'].includes(req.url)) { res.writeHead(404).end(); return; }
    const chunks = []; let bytes = 0;
    for await (const chunk of req) { bytes += chunk.length; if (bytes > 32768) throw new Error(); chunks.push(chunk); }
    const introspect = req.url === '/internal/auth/introspect';
    if (introspect) {
      count += 1;
      if (armed && count === 2) {
        waiting = true;
        await new Promise((done) => {
          const expiry = setTimeout(done, 2500);
          release = () => { clearTimeout(expiry); done(); };
        });
        waiting = false; release = undefined;
        armed = false;
      }
      if (mode === 'disconnect') { res.destroy(); return; }
      // Keep the response header pending so the Tenant fetch itself times out.
      // Sending headers first would move the timeout into response.json(), which
      // exercises malformed-body handling instead of the dependency-unavailable path.
      if (mode === 'slow') return;
      if (mode === 'malformed') { res.setHeader('Content-Type', 'application/json'); res.end('{}'); return; }
    }
    const upstream = await fetch('http://auth-service:8080' + req.url, {
      method: req.method, headers: { 'Content-Type': 'application/json', Cookie: req.headers.cookie || '',
        Authorization: introspect && mode === 'credential' ? 'Bearer ' + 'wrong'.repeat(10) : req.headers.authorization || '' },
      body: chunks.length ? Buffer.concat(chunks) : undefined, signal: AbortSignal.timeout(4000)
    });
    res.statusCode = upstream.status; res.setHeader('Content-Type', 'application/json');
    res.end(await upstream.text());
  } catch { if (!res.destroyed && !res.headersSent) res.writeHead(503).end('{}'); else res.destroy(); }
});
server.listen(8080, '0.0.0.0');
process.once('SIGTERM', () => { reset(); server.closeAllConnections(); server.close(); });
