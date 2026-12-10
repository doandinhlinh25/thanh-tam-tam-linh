/**
 * Export only the fixed HTTP counters emitted by the local proxies.
 * @param {string} line A container log line, optionally prefixed by Compose.
 * @returns {string} Safe method/status/duration fields, or an empty string.
 */
export function requestLogLine(line) {
  const match = /^(?:[A-Za-z0-9_.-]+\s+\|\s+)?local_auth_http method=(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS|CONNECT|TRACE) status=([1-5]\d{2}) duration=(\d+\.\d{3})\s*$/.exec(line);
  return match ? `local_auth_http method=${match[1]} status=${match[2]} duration=${match[3]}\n` : "";
}
