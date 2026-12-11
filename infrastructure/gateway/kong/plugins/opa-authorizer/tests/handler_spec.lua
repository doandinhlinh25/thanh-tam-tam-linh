local FAIL_OPEN_VALUES = { false, true }
local UNAVAILABLE_STATUS = 503
local DENIED_STATUS = 403
local test_case
local captured_timeout
local fail_open
local response
local case_index

package.preload["cjson.safe"] = function()
  return {
    encode = function(input)
      test_case.opa_input = input

      if test_case.encode_error then
        return nil, test_case.encode_error
      end

      return "encoded-request"
    end,
    decode = function()
      if test_case.decode_error then
        return nil, test_case.decode_error
      end

      return test_case.decoded_body
    end,
  }
end

package.preload["resty.http"] = function()
  return {
    new = function()
      return {
        set_timeout = function(_, timeout)
          captured_timeout = timeout
        end,
        request_uri = function()
          return test_case.opa_response, test_case.request_error
        end,
      }
    end,
  }
end

kong = {
  client = {
    get_consumer = function()
      return nil
    end,
  },
  log = {
    err = function()
      return nil
    end,
  },
  request = {
    get_header = function(header_name)
      return (test_case.request_headers or {})[string.lower(header_name)]
    end,
    get_host = function()
      return "gateway.test"
    end,
    get_method = function()
      return test_case.method or "GET"
    end,
    get_path = function()
      return test_case.path or "/api/tenants"
    end,
    get_scheme = function()
      return "https"
    end,
  },
  response = {
    exit = function(status, body, headers)
      return {
        status = status,
        body = body,
        headers = headers,
      }
    end,
  },
}

local source_path = debug.getinfo(1, "S").source:sub(2)
local test_directory = source_path:match("^(.*[/\\])")
local handler = dofile(test_directory .. "../handler.lua")

local function access(test_data, fail_open_value)
  test_case = test_data
  test_case.opa_response = test_case.opa_response or { status = 200, body = "decision" }

  return handler:access({
    denied_status = DENIED_STATUS,
    fail_open = fail_open_value,
    forward_headers = {},
    opa_url = "http://opa:8181/v1/data/saas/authz/decision",
    timeout = 3000,
    unavailable_status = UNAVAILABLE_STATUS,
  })
end

local function assert_both_fail_open_values(test_data, expected_status, case_name)
  for case_index = 1, #FAIL_OPEN_VALUES do
    fail_open = FAIL_OPEN_VALUES[case_index]
    response = access(test_data, fail_open)

    if expected_status then
      assert(response ~= nil, case_name .. " must return a response")
      assert(response.status == expected_status, case_name .. " returned an unexpected status")
    else
      assert(response == nil, case_name .. " must preserve handler continuation")
    end
  end
end

local failure_cases = {
  {
    name = "encode failure",
    encode_error = "encode failed",
  },
  {
    name = "timeout",
    request_error = "timeout",
  },
  {
    name = "connection refused",
    request_error = "connection refused",
  },
  {
    name = "HTTP 400",
    opa_response = { status = 400, body = "{}" },
  },
  {
    name = "HTTP 500",
    opa_response = { status = 500, body = "{}" },
  },
  {
    name = "malformed JSON",
    opa_response = { status = 200, body = "not-json" },
    decode_error = "malformed JSON",
  },
}

local decision_cases = {
  {
    name = "missing decision",
    decoded_body = {},
    expected_status = DENIED_STATUS,
  },
  {
    name = "object allow false",
    decoded_body = { result = { allow = false } },
    expected_status = DENIED_STATUS,
  },
  {
    name = "object allow true",
    decoded_body = { result = { allow = true } },
    expected_status = nil,
  },
  {
    name = "bare boolean true",
    decoded_body = { result = true },
    expected_status = nil,
  },
  {
    name = "bare boolean false",
    decoded_body = { result = false },
    expected_status = DENIED_STATUS,
  },
}

for case_index = 1, #failure_cases do
  assert_both_fail_open_values(failure_cases[case_index], UNAVAILABLE_STATUS, failure_cases[case_index].name)
end

for case_index = 1, #decision_cases do
  assert_both_fail_open_values(decision_cases[case_index], decision_cases[case_index].expected_status, decision_cases[case_index].name)
end

assert(captured_timeout == 3000, "configured OPA timeout must be applied")

access({
  decoded_body = { result = { allow = false } },
  opa_response = { status = 200, body = "decision" },
  request_headers = {
    ["x-user-id"] = "spoofed-user",
    ["x-authenticated-user-id"] = "spoofed-authenticated-user",
    ["x-authenticated-tenant-id"] = "spoofed-tenant",
  },
}, false)

assert(test_case.opa_input.input.request.http.headers["x-user-id"] == nil, "client X-User-Id must not enter OPA input")
assert(test_case.opa_input.input.request.http.headers["x-authenticated-user-id"] == nil, "client x-authenticated-user-id must not enter OPA input")
assert(test_case.opa_input.input.request.http.headers["x-authenticated-tenant-id"] == nil, "client x-authenticated-tenant-id must not enter OPA input")

print("opa-authorizer handler regression tests passed")
