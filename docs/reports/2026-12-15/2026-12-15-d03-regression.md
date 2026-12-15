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
| Settled full run | `mvnw.cmd test` | 227 tests, 0 failures, 0 errors, 16 skipped; BUILD SUCCESS (2026-12-15 13:00:26 ICT), on source code snapshot `28f5c606ccb69f4dd8ae7076c53c78ba95010e32`. Linux-specific tests were skipped because `D03_REDIS_LINUX_ROOT` was unset. |
| Linux terminal recovery | `-Dtest=RedisAclPersistenceTest#linuxTerminalRecoveryAndAckRespectDurableQuarantine test` | 1 test, 0 failures/errors/skips; BUILD SUCCESS against the official Redis 8.4.4 Linux candidate via WSL and isolated D03 MongoDB fixture. |
| Response-loss tests | `-Dtest=RedisPublicationResponseLossTest test` | 2 tests, 0 failures/errors/skips; BUILD SUCCESS. |

The isolated method/class passed after the first full-run failure. Full run 2 overlapped concurrent source changes and is not treated as a clean-snapshot result. The settled full run at `28f5c60` passed with 16 skips and no failures. The later terminal recovery and response-loss targeted tests also passed on Linux Redis 8.4.4 and the existing Redis/Mongo fixtures. Linux-only tests were skipped by the settled full run and separately exercised with their dedicated Linux candidate.

These results do not establish full D03 acceptance, Linux Redis deployment configuration, MongoDB multi-node behavior, or Gateway/OPA upload integration.
