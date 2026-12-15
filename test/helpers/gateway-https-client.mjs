import { request as httpsRequest } from 'node:https';
import { request as httpRequest } from 'node:http';
import { readFileSync } from 'node:fs';
import { MAX_GATEWAY_TEST_RESPONSE_BYTES, decodeGatewayTestResponse } from '../gateway-auth-response.mjs';

/** Send the original request target, without URL path normalization, redirects or retries.
 * @param {string} path Raw path/query. @param {object} options Fixture request options.
 * @returns {Promise<object>} Bounded response. Credentials are never sent over HTTP.
 */
export function requestGateway(path, { method = 'GET', session, body, rawBody, headers = {}, http = false, rawStatuses = [] } = {}) {
  if (!path.startsWith('/') || /[\r\n]/.test(path)) throw new Error('Invalid fixture request target');
  const encoded = rawBody ?? (body === undefined ? undefined : JSON.stringify(body));
  const requestHeaders = { Origin: 'https://kong:8443', ...headers };
  if (encoded !== undefined && rawBody === undefined) {
    requestHeaders['Content-Type'] = 'application/json';
    requestHeaders['Content-Length'] = Buffer.byteLength(encoded);
  }
  if (rawBody !== undefined) requestHeaders['Content-Length'] = rawBody.length;
  if (session?.cookie && !http) requestHeaders.Cookie = session.cookie;
  if (session?.csrfToken && !http) requestHeaders['X-CSRF-Token'] = session.csrfToken;
  if (http) for (const key of Object.keys(requestHeaders)) {
    if (['cookie', 'x-csrf-token', 'authorization'].includes(key.toLowerCase())) delete requestHeaders[key];
  }
  if (!Array.isArray(rawStatuses) || rawStatuses.some((status) => ![400, 426, 502, 503, 504].includes(status)))
    throw new Error('Only explicit boundary or upstream errors may accept non-JSON');
  return new Promise((resolve, reject) => {
    const transport = http ? httpRequest : httpsRequest;
    const req = transport({ hostname: 'kong', port: http ? 8000 : 8443, path, method,
      headers: requestHeaders, agent: false, signal: AbortSignal.timeout(20000),
      ...(http ? {} : { ca: readFileSync('/run/ca.pem'), servername: 'kong' }) }, (res) => {
      const chunks = []; let bytes = 0;
      res.on('data', (chunk) => {
        bytes += chunk.length;
        if (bytes > MAX_GATEWAY_TEST_RESPONSE_BYTES) {
          res.destroy(); req.destroy(); reject(new Error('Fixture response exceeds size limit')); return;
        }
        chunks.push(chunk);
      });
      res.on('error', () => reject(new Error('Fixture response interrupted')));
      res.on('end', () => {
        try {
          const raw = Buffer.concat(chunks).toString();
          let decoded;
          try { decoded = decodeGatewayTestResponse(raw, res.statusCode); }
          catch (error) {
            if (!rawStatuses.includes(res.statusCode) || bytes > MAX_GATEWAY_TEST_RESPONSE_BYTES) throw error;
            decoded = { body: null, bodyFormat: 'non-json' };
          }
          resolve({ status: res.statusCode, headers: res.headers, rawHeaders: res.rawHeaders, raw, ...decoded });
        } catch (error) { reject(error); }
      });
    });
    req.on('error', () => reject(new Error('Fixture HTTPS request failed')));
    req.end(encoded);
  });
}
