-- The Gateway owns this request-local exchange. Client headers never supply facts.
local json = require "cjson.safe"
local http = require "resty.http"
local M = {}
local ACTION = "document:upload"
local PATH = "^/api/v1/courses/([a-f0-9]+)/documents$"
local ID = "^[a-f0-9]+$"
local UUID = "^[a-f0-9]+$"
local HEADERS = { "x-user-id", "x-subject-id", "x-tenant-id", "x-course-id",
  "x-role", "x-permission", "x-permissions", "x-authorization-facts",
  "x-actor-delegation", "x-authenticated-user", "x-authenticated-tenant" }

local function reject(status, message)
  return kong.response.exit(status, { message = message })
end

local function valid_id(value)
  return type(value) == "string" and #value == 24 and value:match(ID) ~= nil
end

local function configuration()
  local value = json.decode(ngx.decode_base64(os.getenv("GATEWAY_UPLOAD_CONFIG") or "") or "")
  if type(value) ~= "table" or type(value.token) ~= "string" or #value.token < 32
    or type(value.origins) ~= "table" then return nil end
  return value
end

function M.access(config, make_input)
  local settings = configuration()
  if not settings then return reject(503, "Authorization service unavailable.") end
  local origin = kong.request.get_header("origin")
  local allowed = false
  for _, candidate in ipairs(settings.origins) do
    if type(candidate) == "string" and candidate ~= "*" and candidate ~= "" and candidate == origin then
      allowed = true
    end
  end
  if not allowed then return reject(403, "Origin is not allowed.") end
  kong.ctx.plugin.upload_origin = origin
  local method = kong.request.get_method()
  if method == "OPTIONS" then
    if kong.request.get_header("access-control-request-method") ~= "POST" then
      return reject(403, "Method is not allowed.")
    end
    return kong.response.exit(204)
  end
  local path = kong.request.get_path()
  local raw = (ngx.var.request_uri or ""):match("^[^?]*")
  local course = path:match(PATH)
  local request_id = ngx.var.request_id
  if method ~= "POST" or raw ~= path or not valid_id(course)
    or type(request_id) ~= "string" or #request_id ~= 32 or not request_id:match(UUID) then
    return reject(403, "Invalid upload scope.")
  end
  local cookie = kong.request.get_header("cookie")
  local csrf = kong.request.get_header("x-csrf-token")
  if not cookie then return reject(401, "Session required.") end
  if not csrf or csrf == "" then return reject(403, "CSRF proof required.") end
  local client = http.new()
  client:set_timeout(config.timeout)
  local payload = json.encode({ courseId = course, requestId = request_id, action = ACTION })
  if not payload then return reject(503, "Authorization service unavailable.") end
  local response = client:request_uri(config.tenant_url, {
    method = "POST", body = payload,
    headers = { ["Content-Type"] = "application/json", Authorization = "Bearer " .. settings.token,
      Cookie = cookie, Origin = origin, ["X-CSRF-Token"] = csrf },
  })
  if not response then return reject(503, "Authorization service unavailable.") end
  if response.status == 401 then
    local failure = json.decode(response.body or "")
    if type(failure) == "table" and failure.reasonCode == "SESSION_INVALID" then
      return reject(401, "Invalid session.")
    end
    return reject(503, "Authorization service unavailable.")
  end
  if response.status == 403 or response.status == 404 then return reject(403, "Access denied.") end
  if response.status ~= 200 then return reject(503, "Authorization service unavailable.") end
  local body = json.decode(response.body or "")
  local facts = type(body) == "table" and body.data
  if type(facts) ~= "table" or body.code ~= "success" or facts.requestId ~= request_id
    or facts.courseId ~= course or facts.action ~= ACTION or not valid_id(facts.subjectId)
    or not valid_id(facts.tenantId) or facts.sessionVerified ~= true
    or facts.permissionGranted ~= true or facts.csrfVerified ~= true then
    return reject(503, "Authorization response invalid.")
  end
  local input = { input = {
    request = { method = method, path = path },
    facts = { requestId = request_id, subjectId = facts.subjectId, tenantId = facts.tenantId,
      courseId = course, action = ACTION, sessionVerified = true, permissionGranted = true,
      csrfVerified = true, originVerified = true },
  } }
  local encoded = json.encode(input)
  if not encoded then return reject(503, "Authorization service unavailable.") end
  local decision = client:request_uri(config.opa_url, {
    method = "POST", body = encoded, headers = { ["Content-Type"] = "application/json" },
  })
  if not decision or decision.status ~= 200 then return reject(503, "Authorization service unavailable.") end
  local result = json.decode(decision.body or "")
  if type(result) ~= "table" or type(result.result) ~= "table"
    or type(result.result.allow) ~= "boolean" then return reject(503, "Authorization response invalid.") end
  if result.result.allow ~= true then return reject(403, "Access denied.") end
  for _, header in ipairs(HEADERS) do kong.service.request.clear_header(header) end
end

function M.header_filter()
  local origin = kong.ctx.plugin.upload_origin
  if not origin then return end
  kong.response.set_header("Access-Control-Allow-Origin", origin)
  kong.response.set_header("Access-Control-Allow-Credentials", "true")
  kong.response.set_header("Vary", "Origin")
  kong.response.set_header("Access-Control-Allow-Methods", "POST, OPTIONS")
  kong.response.set_header("Access-Control-Allow-Headers", "Content-Type, X-CSRF-Token, Idempotency-Key")
end

return M
