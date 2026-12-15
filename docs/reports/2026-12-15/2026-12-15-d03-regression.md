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
| Linux pending recovery fairness | `-Dtest=RedisAclPersistenceTest#linuxPendingScanWrapsEvenWhenNewMessagesKeepArriving test` | 1 test, 0 failures/errors/skips; BUILD SUCCESS. Each scan iteration adds and delivers another pending entry until the earliest entry is revisited. |
| Linux DLQ lost-response recovery | `-Dtest=RedisAclPersistenceTest#linuxDeadLetterRecoveryDeduplicatesLostWaitaofResponse test` | 1 test, 0 failures/errors/skips; BUILD SUCCESS against the official Redis 8.4.4 Linux candidate and isolated MongoDB fixture. Lost WAITAOF response leaves source pending; lease recovery confirms the intent and deduplicates the DLQ record. |
| Response-loss tests | `-Dtest=RedisPublicationResponseLossTest test` | 2 tests, 0 failures/errors/skips; BUILD SUCCESS. |
| Pending recovery feature regression | `-Dtest=RedisExtractionWorkerTest test` | 20 tests, 0 failures/errors, 2 skipped; BUILD SUCCESS, including the growing-pending fairness case. |
| Listener fixture isolation | Two targeted `RedisExtractionWorkerTest` methods | 2 tests, each 1/1 with 0 failures/errors/skips. |
| Fairness fixture cleanup | `-Dtest=RedisExtractionWorkerTest#pendingScanWrapsEvenWhenNewMessagesKeepArriving test` | 1 test, 0 failures/errors/skips. Unique group destroyed; three synthetic entries retained to avoid global `XDEL`. |
| Latest full regression | `mvnw.cmd test` | 228 tests, 0 failures, 0 errors, 16 skipped; BUILD SUCCESS (2026-12-15 13:13:50 ICT), on code snapshot `acd400bdbd49af19109c9f69d93205cfe7ab6b47`. Linux-only tests were separately exercised with the official candidate. |

The isolated method/class passed after the first full-run failure. Full run 2 overlapped concurrent source changes and is not treated as a clean-snapshot result. The settled full run at `28f5c60` passed with 16 skips and no failures. After the bounded pending-scan feature landed, `RedisExtractionWorkerTest` passed 20/20 executed cases and the latest full run at `acd400b` passed 228 tests with 16 skips. The Linux terminal recovery and response-loss targeted tests also passed on Redis 8.4.4 Linux and the existing Redis/Mongo fixtures.

These results do not establish full D03 acceptance, Linux Redis deployment configuration, MongoDB multi-node behavior, or Gateway/OPA upload integration.
