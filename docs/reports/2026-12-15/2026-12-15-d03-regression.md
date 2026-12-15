# D03 Document Service regression — 2026-12-15

## Environment

- Java 21, Document Service Maven wrapper.
- MongoDB `d03c01` replica set at `127.0.0.1:27052`, database `d03_pages_fixture`.
- Existing D03 Redis fixture at `127.0.0.1:16393`.
- No containers or shared services were restarted or reconfigured.

## Results

| Run | Command | Result |
|---|---|---|
| Full run 1 | `mvnw.cmd test` | 226 tests, 1 failure, 0 errors, 15 skipped. Failure: `PreparedRetryPublisherTest.earlyStreamDeliveryWaitsForDurableConfirmation`, expected no listener error, received `IllegalArgumentException: Invalid ingestion event`. |
| Isolated method | `-Dtest=PreparedRetryPublisherTest#earlyStreamDeliveryWaitsForDurableConfirmation test` | 1 test, 0 failures/errors/skips. |
| Isolated class | `-Dtest=PreparedRetryPublisherTest test` | 14 tests, 0 failures/errors, 3 skipped. |
| Full run 2 | `mvnw.cmd test` | 226 tests, 0 failures, 0 errors, 15 skipped; BUILD SUCCESS. |

The isolated method/class passed after the first full-run failure. The second full run overlapped concurrent changes on the shared D03 branch: commit `3b9dade50cef9b7b1bbe21a0cb426bf22fb8c491` updated recovery test isolation while the run was underway, and a Redis ACL test file was also being edited concurrently. Therefore the second result is recorded as a successful regression run on the shared checkout, not as a reproducible clean-snapshot result. The first failure remains an intermittent regression signal requiring a follow-up run after concurrent edits settle.

These results do not establish full D03 acceptance, Linux Redis deployment configuration, MongoDB multi-node behavior, or Gateway/OPA upload integration.
