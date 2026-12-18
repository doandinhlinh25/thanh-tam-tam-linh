package saas.upload

import rego.v1

default decision := {"allow": false}

decision := {"allow": true} if {
  input.request.method == "POST"
  regex.match("^/api/v1/courses/[a-f0-9]{24}/documents$", input.request.path)
  facts := input.facts
  regex.match("^[a-f0-9]{32}$", facts.requestId)
  regex.match("^[a-f0-9]{24}$", facts.subjectId)
  regex.match("^[a-f0-9]{24}$", facts.tenantId)
  regex.match("^[a-f0-9]{24}$", facts.courseId)
  input.request.path == sprintf("/api/v1/courses/%s/documents", [facts.courseId])
  facts.action == "document:upload"
  facts.sessionVerified == true
  facts.permissionGranted == true
  facts.csrfVerified == true
  facts.originVerified == true
}
