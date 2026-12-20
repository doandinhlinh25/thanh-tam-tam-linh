# Auth transport CI backport

The current own PR heads still contained the older Auth client body parser.
CI reproduced test/tenant-course.integration.ts:391: expected
AUTH_SERVICE_UNAVAILABLE, actual AUTH_RESPONSE_INVALID on a response-body
timeout/disconnect. Repeated retries do not fix this transport classification.

Main already contains the targeted fixes aaccde295a4a31d256edaa3f518445ae4a3af62f
and09db0146e5e4241040875e7c923339184d4f3d7b by doandinhlinh25. This repair
backports only their Auth helper and integration-fixture changes from published
main fbde8df254f3022419dcf58229f1c5e47f6f3b5c to the user's own branches.
No other author's branch, frontend or main is modified.

Timeout/abort/Undici body transport failures remain503
AUTH_SERVICE_UNAVAILABLE, while malformed JSON and null/schema-invalid payloads
remain503 AUTH_RESPONSE_INVALID. Malformed dependency data never becomes a
successful identity or a user SESSION_INVALID response. Parsing and payload
validation are separated to avoid treating validation TypeErrors as transport.
The fixture gives slow bodies an unambiguous delay and adds a null response case;
no existing assertion is relaxed or removed.

Run full Node/build and typecheck before publishing, then verify each final head
through real CI. This is a targeted backport, not acceptance of unrelated CI01
changes or an independent PR approval. Existing protected frontend/ci-required
workflow dependencies and merge conflicts with newer main remain separate gates.
