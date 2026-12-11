package saas.authz

import rego.v1

test_default_denies_request if {
  decision.allow == false
  decision.status == 403
}

test_empty_input_denies_request if {
  decision.allow == false with input as {}
  decision.status == 403 with input as {}
}

test_missing_request_fields_denies_request if {
  decision.allow == false with input as {"request": {"http": {}}}
  decision.status == 403 with input as {"request": {"http": {}}}
}

test_untrusted_identity_headers_do_not_allow_request if {
  decision.allow == false with input as {
    "request": {
      "http": {
        "headers": {
          "X-User-Id": "spoofed-user",
          "x-authenticated-user-id": "spoofed-authenticated-user",
          "x-authenticated-tenant-id": "spoofed-tenant",
        },
      },
    },
  }
  decision.status == 403 with input as {
    "request": {
      "http": {
        "headers": {
          "X-User-Id": "spoofed-user",
          "x-authenticated-user-id": "spoofed-authenticated-user",
          "x-authenticated-tenant-id": "spoofed-tenant",
        },
      },
    },
  }
}
