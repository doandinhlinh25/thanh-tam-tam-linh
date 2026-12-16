package saas.upload

import rego.v1

valid := {
  "request": {"method": "POST", "path": "/api/v1/courses/0123456789abcdef01234567/documents"},
  "facts": {
    "requestId": "0123456789abcdef0123456789abcdef",
    "subjectId": "0123456789abcdef01234567",
    "tenantId": "abcdef0123456789abcdef01",
    "courseId": "0123456789abcdef01234567",
    "action": "document:upload",
    "sessionVerified": true, "permissionGranted": true,
    "csrfVerified": true, "originVerified": true,
  },
}

test_allowed if {
  decision.allow with input as valid
}

test_missing_facts_denied if {
  not decision.allow with input as {}
}

test_invalid_facts_denied if {
  every change in [
    {"action": "course:read"}, {"courseId": "abcdef0123456789abcdef01"},
    {"subjectId": ""}, {"tenantId": ""}, {"requestId": ""},
    {"sessionVerified": false}, {"permissionGranted": false},
    {"csrfVerified": false}, {"originVerified": false},
  ] {
    not decision.allow with input as object.union(valid, {"facts": object.union(valid.facts, change)})
  }
}

test_wrong_method_denied if {
  not decision.allow with input as object.union(valid, {"request": {"method": "GET", "path": valid.request.path}})
}
