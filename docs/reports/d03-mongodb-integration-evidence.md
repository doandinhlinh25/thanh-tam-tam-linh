# D03 MongoDB integration — disposition and evidence

Baseline: 365ca45a34c609962f05836fb3ecd0b0118258b4. Evidence below is provisional and is not final acceptance.

## Source disposition (31 files)

| Source file | Target path | Disposition | Reason / evidence |
|---|---|---|---|
| `infrastructure/sandbox/d03-compose.yaml` | Chưa port | ADAPT | Cần đối chiếu main và tích hợp từng phần |
| `infrastructure/sandbox/d03-redis-acl-init.sh` | Chưa port | ARCHIVE_ONLY | Giữ source làm tham chiếu; chưa tích hợp |
| `infrastructure/sandbox/d03.env.example` | Chưa port | ADAPT | Cần đối chiếu main và tích hợp từng phần |
| `services/document-service/.env.example` | `services/document-service/.env.example` | ADAPT | Cần đối chiếu main và tích hợp từng phần |
| `services/document-service/database/migrations/002_extracted_pages.sql` | Chưa port | REIMPLEMENT_MONGODB | SQL cũ cần thay bằng MongoDB; kiểm tra target nếu có |
| `services/document-service/database/migrations/003_extraction_message_audit.sql` | Chưa port | REIMPLEMENT_MONGODB | SQL cũ cần thay bằng MongoDB; kiểm tra target nếu có |
| `services/document-service/pom.xml` | `services/document-service/pom.xml` | ADAPT | Cần đối chiếu main và tích hợp từng phần |
| `services/document-service/src/main/java/com/linh/document/config/DocumentRedisConfiguration.java` | Chưa port | ARCHIVE_ONLY | Giữ source làm tham chiếu; chưa tích hợp |
| `services/document-service/src/main/java/com/linh/document/constants/DocumentContract.java` | `services/document-service/src/main/java/com/linh/document/constants/DocumentContract.java` | ADAPT | Cần đối chiếu main và tích hợp từng phần |
| `services/document-service/src/main/java/com/linh/document/DocumentApplication.java` | `services/document-service/src/main/java/com/linh/document/DocumentApplication.java` | ADAPT | Cần đối chiếu main và tích hợp từng phần |
| `services/document-service/src/main/java/com/linh/document/repository/DocumentsRepository.java` | `services/document-service/src/main/java/com/linh/document/repository/DocumentsRepository.java` | REIMPLEMENT_MONGODB | SQL cũ cần thay bằng MongoDB; kiểm tra target nếu có |
| `services/document-service/src/main/java/com/linh/document/repository/ExtractedPagesRepository.java` | `services/document-service/src/main/java/com/linh/document/repository/ExtractedPagesRepository.java` | REIMPLEMENT_MONGODB | SQL cũ cần thay bằng MongoDB; kiểm tra target nếu có |
| `services/document-service/src/main/java/com/linh/document/repository/ExtractionMessageAuditRepository.java` | Chưa port | REIMPLEMENT_MONGODB | SQL cũ cần thay bằng MongoDB; kiểm tra target nếu có |
| `services/document-service/src/main/java/com/linh/document/services/extraction/ExtractedPage.java` | `services/document-service/src/main/java/com/linh/document/services/extraction/ExtractedPage.java` | REUSE | Đã port parser/fixture; đối chiếu mã trong worktree |
| `services/document-service/src/main/java/com/linh/document/services/extraction/impl/DocumentExtractionProcessor.java` | Chưa port | REIMPLEMENT_MONGODB | SQL cũ cần thay bằng MongoDB; kiểm tra target nếu có |
| `services/document-service/src/main/java/com/linh/document/services/extraction/impl/ExtractionMessageDecisionService.java` | Chưa port | REIMPLEMENT_MONGODB | SQL cũ cần thay bằng MongoDB; kiểm tra target nếu có |
| `services/document-service/src/main/java/com/linh/document/services/extraction/impl/PdfBoxTextExtractor.java` | `services/document-service/src/main/java/com/linh/document/services/extraction/impl/PdfBoxTextExtractor.java` | REUSE | Đã port parser/fixture; đối chiếu mã trong worktree |
| `services/document-service/src/main/java/com/linh/document/services/extraction/IPdfTextExtractor.java` | `services/document-service/src/main/java/com/linh/document/services/extraction/IPdfTextExtractor.java` | REUSE | Đã port parser/fixture; đối chiếu mã trong worktree |
| `services/document-service/src/main/java/com/linh/document/services/extraction/PdfExtractionException.java` | `services/document-service/src/main/java/com/linh/document/services/extraction/PdfExtractionException.java` | REUSE | Đã port parser/fixture; đối chiếu mã trong worktree |
| `services/document-service/src/main/java/com/linh/document/services/queue/impl/RedisExtractionWorker.java` | `services/document-service/src/main/java/com/linh/document/services/queue/impl/RedisExtractionWorker.java` | ADAPT | v3.25 partial reservation entry point; listener, extraction, audit and ACK remain unimplemented |
| `services/document-service/src/main/java/com/linh/document/services/queue/impl/RedisIngestionQueueImpl.java` | `services/document-service/src/main/java/com/linh/document/services/queue/impl/RedisIngestionQueueImpl.java` | ADAPT | Cần đối chiếu main và tích hợp từng phần |
| `services/document-service/src/main/java/com/linh/document/services/storage/IDocumentObjectStore.java` | `services/document-service/src/main/java/com/linh/document/services/storage/IDocumentObjectStore.java` | ADAPT | Cần đối chiếu main và tích hợp từng phần |
| `services/document-service/src/main/java/com/linh/document/services/storage/impl/S3DocumentObjectStoreImpl.java` | `services/document-service/src/main/java/com/linh/document/services/storage/impl/S3DocumentObjectStoreImpl.java` | ADAPT | Cần đối chiếu main và tích hợp từng phần |
| `services/document-service/src/main/java/com/linh/document/utils/IngestionJobIds.java` | `services/document-service/src/main/java/com/linh/document/utils/IngestionJobIds.java` | ADAPT | Cần đối chiếu main và tích hợp từng phần |
| `services/document-service/src/main/resources/application.properties` | `services/document-service/src/main/resources/application.properties` | ADAPT | Cần đối chiếu main và tích hợp từng phần |
| `services/document-service/src/test/java/com/linh/document/services/extraction/impl/DocumentExtractionProcessorTest.java` | Chưa port | REIMPLEMENT_MONGODB | SQL cũ cần thay bằng MongoDB; kiểm tra target nếu có |
| `services/document-service/src/test/java/com/linh/document/services/extraction/impl/PdfBoxTextExtractorTest.java` | `services/document-service/src/test/java/com/linh/document/services/extraction/impl/PdfBoxTextExtractorTest.java` | REUSE | Đã port parser/fixture; đối chiếu mã trong worktree |
| `services/document-service/src/test/java/com/linh/document/services/queue/impl/RedisExtractionWorkerTest.java` | `services/document-service/src/test/java/com/linh/document/services/queue/impl/RedisExtractionWorkerTest.java` | ADAPT | v3.25 MongoDB/Redis reservation tests; not full worker integration |
| `services/document-service/src/test/java/com/linh/document/services/queue/impl/RedisIngestionQueueImplTest.java` | `services/document-service/src/test/java/com/linh/document/services/queue/impl/RedisIngestionQueueImplTest.java` | ADAPT | Cần đối chiếu main và tích hợp từng phần |
| `services/document-service/src/test/resources/fonts/NotoSans.ttf` | `services/document-service/src/test/resources/fonts/NotoSans.ttf` | REUSE | Đã port parser/fixture; đối chiếu mã trong worktree |
| `services/document-service/src/test/resources/fonts/OFL.txt` | `services/document-service/src/test/resources/fonts/OFL.txt` | REUSE | Đã port parser/fixture; đối chiếu mã trong worktree |

## Mandatory gate inventory

Specific requirements must be mapped to assertions before acceptance. PARTIAL entries cite limited evidence; targeted tests do not establish complete gates.

| Gate | Requirement | Test / assertion / environment | Snapshot | Status | Missing evidence |
|---|---|---|---|---|---|
| T01 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T02 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T03 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T04 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T05 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T06 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T07 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T08 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T09 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T10 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T11 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T12 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T13 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T14 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T15 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T16 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T17 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T18 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T19 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T20 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T21 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T22 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T23 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T24 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T25 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T26 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T27 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T28 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T29 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T30 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T31 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| ACL01 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| ACL02 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| ACL03 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| ACL04 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| ACL05 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| ACL06 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| ACL07 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| ACL08 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| ACL09 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| ACL10 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| ACL11 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| ACL12 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| ACL13 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| ACL14 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| ACL15 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| ACL16 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| ACL17 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| H01 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| H02 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| H03 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| H04 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| H05 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| H06 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| H07 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| A01 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| A02 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| A03 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| A04 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| A05 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| A06 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| A07 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| A08 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| A09 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| A10 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| A11 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| A12 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| A13 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| A14 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| A15 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| A16 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| A17 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| P01 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| P02 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| P03 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| P04 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| P05 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| P06 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| P07 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| P08 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| P09 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| P10 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| P11 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| P12 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| P13 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| P14 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| P15 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| P16 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| P17 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| P18 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| P19 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| P20 | DEFINITION_MISSING — approved gate definition not available | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| M01 | Replica set and transaction configuration | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| M02 | Collection and index initialization idempotent | ExtractedPagesRepositoryTest initialization twice; d03fault single-node | 365ca45 + working tree | PARTIAL | Full gate evidence and final commit |
| M03 | Unique pages audit attempts identities | ExtractedPagesRepositoryTest and ExtractionAttemptsRepositoryTest partial identities | 365ca45 + working tree | PARTIAL | Full gate evidence and final commit |
| M04 | Multi-document transaction rollback | ExtractedPagesRepositoryTest rollback fixture | 365ca45 + working tree | PARTIAL | Full gate evidence and final commit |
| M05 | Lifecycle race and page persistence | ExtractionReservationServiceTest.lifecycleMutationConflictsWithOverlappingExtractionTransaction: independent MongoDB sessions, stale transaction and VERSION/DELETING/DELETED writes; verifies write conflict, no pages and unchanged attempt/job | 07aacf8 + working tree; MongoDB single-node replica set | PARTIAL | Remaining lifecycle races, failover and final commit evidence |
| M06 | Transient transaction retry | ExtractionReservationServiceTest MongoDB failCommand once | 365ca45 + working tree | PARTIAL | Full gate evidence and final commit |
| M07 | Unknown commit reconciliation | ExtractionCommitServiceTest simulated application response loss only | 365ca45 + working tree | PARTIAL | Full gate evidence and final commit |
| M08 | MongoDB restart durability | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| M09 | Worker fencing and concurrent processing | ExtractionReservationServiceTest stale snapshot races; RedisExtractionWorkerTest.concurrentDuplicateStreamEntriesGrantOnlyOneReservation and takeoverPreventsOldWorkerFromCommittingPages: two Redis entries, concurrent calls, MongoDB ledger/job/pages assertions and stale commit rejection | 1ab41b8 + v3.25 diff; isolated MongoDB 7 one-node replica set and Redis 8.4.6 | PARTIAL | Race C at expiry boundary, deterministic transaction-overlap Race E, actual listener and extraction, transaction majority durability and multi-node failover remain unverified |
| M10 | Document ID mapping | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| M11 | BSON size and resource limits | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| M12 | No SQL runtime dependency | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| M13 | Upload and job regression | MongoDocumentsRepositoryTest loopback fixture | 365ca45 + working tree | PARTIAL | Full gate evidence and final commit |
| M14 | Tenant isolation | ExtractedPagesRepositoryTest scoped records | 365ca45 + working tree | PARTIAL | Full gate evidence and final commit |
| M15 | Publication intent and Redis reconciliation | IngestionPublicationClaimsTest.recoveryClaimHasOneOwnerAndExpiredClaimCanBeTakenOverWithoutReplay: competing recovery claims, tenant isolation, expiry takeover and unchanged uncertain state on isolated MongoDB 7 | 09e5e07 | PARTIAL | Recovery is not wired into publisher; confirmation, Redis reconciliation, restart, WAITAOF and controlled replay remain unverified |
| M16 | Primary failover | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |

## v3.22 continuation

Backup `d03-mongo-backup-bcf49c5-v322-20261205` contains a verified complete Git bundle, a HEAD archive and a SHA-256 manifest. MongoDB fixture `d03-v322-mongo` is an isolated one-node replica set; it is not failover evidence. Redis fixture `d03-v322-redis` uses a separate AOF container. The recovery claim only grants a MongoDB reconciliation lease and does not publish, replay, confirm Redis persistence or activate a worker. M05 remains PARTIAL. Race C coverage starts after lease expiry and does not establish the precise expiry-boundary race. The full D03 implementation, gate mapping and 31-file disposition remain incomplete.

Regression on code subsequently committed as 09e5e07: `services/document-service/mvnw.cmd test`, with `DOCUMENT_PAGES_TEST_MONGODB_URI` and `DOCUMENT_TEST_MONGODB_URI` pointed at isolated loopback MongoDB, `DOCUMENT_MONGO_FAULT_TEST=true`, and `P03_REDIS_PORT=16391`: **90 tests, 0 failures, 0 errors, 0 skipped**, BUILD SUCCESS. Log: `C:/Users/User/MyProjects/d03-mongo-backup-bcf49c5-v322-20261205/regression-v322.log`. Test additions are mapped to M09 and M15 above; this result is not D03 final acceptance.

## Recovery handoff v3.23

This is a consolidated recovery directive provided by the Leader on 2026-12-05, not a verbatim copy or independent verification of the historical MASTER PROMPT v3.0. Scope remains D03 only; D04–D10 are locked. Document remains PROCESSING after extraction. MongoDB is authoritative for document and lifecycle, tenant, jobs, attempts, extracted pages, audit and publication intents. Do not restore PostgreSQL runtime, dual-write, or put Redis/S3 side effects in a retried MongoDB transaction. Use unique tenant/document/version/page identities, majority durability, atomic writes, stable operation identities and consistent multi-collection snapshots plus conditional fencing. An absent record does not establish rollback.

Registration, job and ingestion intent must be durable before Redis publication. Never register an unproven legacy message. Limit application extraction to five attempts: first attempt and four retries at default 5/15/30/60 seconds. Transaction retry, publication retry, renewal and reconciliation do not consume additional attempts. Record stable reservation identity, owner, lease, attempt count, monotonic fencing and durable history. A durable reservation consumes its attempt even if the worker crashes. Stale ownership cannot be revived.

Distinguish TransientTransactionError (bounded retry of the whole transaction with the same operation identity and renewed business checks) from UnknownTransactionCommitResult (retry commit in the same session if possible, otherwise reconcile; do not blindly retry transaction, allocate an additional attempt, rerun committed extraction or ACK). Historical commit does not establish present lifecycle eligibility. Use lifecycle and tenant verification before S3/extraction. Verified stale version is STALE_DOCUMENT_VERSION; verified deleted is DOCUMENT_DELETED; missing is not automatically deleted; DELETING is not DELETED. Unknown/future states require bounded recovery. Verified tenant mismatch requires minimal durable security audit and quarantine, no S3 access or cross-tenant mutation, and ACK only after obligations are met. Do not introduce tombstones or log sensitive content.

### DEC-24 — At-least-once ingestion publication (Leader recovery directive)

Ingestion publication uses at-least-once delivery with stable logical identity and stable publication identity. Controlled replay may produce duplicate Redis messages only after consumer idempotency has sufficient evidence. Duplicates must not create a new job, reset attempt count or fencing counter, restore stale ownership or cause out-of-policy extraction side effects. Publication claim has a lease and ownership guard; expiry does not prove the earlier publication failed and a MongoDB claim does not absolutely fence an external Redis side effect. After publisher response loss or crash retain durable intent, reconcile, acquire a recovery claim, use bounded publication-specific backoff and replay only when consumer idempotency is established, preserving publication identity. Publication recovery does not consume extraction attempts. Never re-register legacy messages. Verified terminal job business evidence may resolve the ingestion obligation without falsely asserting Redis publication was confirmed. Do not claim exactly-once. This decision does not automatically permit duplicate security quarantine or DLQ; those require their own durable intent and deduplication policy.

### DEC-25 — Redis WAITAOF durability (Leader recovery directive)

Redis 8.4.6 is a sandbox candidate, not approval for shared deployment. Validate XADD followed by WAITAOF 1 0 <timeout-ms> on the same physical connection and same Redis instance; inspect the actual result and require at least one local AOF fsync. Timeout or lost response is not confirmation; reconnect does not establish durability of a write on the earlier connection. Do not mark an intent CONFIRMED without sufficient evidence or assume a distributed MongoDB/Redis atomic commit. Do not broaden ACL to all commands or keys, upgrade Redis merely for new idempotency features, or deploy the candidate to shared/production without authorization. Before final acceptance verify compatibility, image provenance and relevant security advisories.

Protect the Redis Evidence Master and prior volumes. Producer, worker, security operator and infrastructure administrator retain distinct scoped privileges; worker must not read DLQ/quarantine when policy prohibits it. Terminal decision and related publication intent must be atomic in MongoDB. ACK requires the applicable durable decision, audit and terminal publication; uncertain or failed DLQ/quarantine publication prevents ACK. Do not let legacy pending or errors block the whole queue. Worker must verify durable registration and acquire fenced reservation before S3/PDFBox extraction and transactional MongoDB page commit; reconcile at runtime and guard lifecycle. No ACK or replay until the respective safety conditions are met.

Continue G01 publication confirmation, recovery claim/renewal/expiry, reconciliation, controlled replay, WAITAOF, restart, upload integration and cutover; G02 races, actual WriteConflict retry, network-level response loss, retry scheduling, unavailability, restart and exhaustion; G03 worker plus audit/security/DLQ/fairness. Use separate MongoDB sessions and real state assertions; a single-node replica set does not prove primary failover. Preserve all 108 gates and 31 dispositions, mark unknown gate definitions DEFINITION_MISSING rather than inventing them, and retain M05 PARTIAL absent full evidence. The only completion status allowed after all implementation and mandatory evidence succeeds is D03_MAIN_MONGODB_INTEGRATION_TEST_PASS_AWAITING_INDEPENDENT_REVIEW; otherwise D03_MAIN_MONGODB_INTEGRATION_IN_PROGRESS. No push, remote merge, history rewrite, production access, weakened security, broader public contract, or self-acceptance.

### v3.23 preliminary evidence

`IngestionIntentPublisher.claimForReconciliation` validates D03 registration before acquiring a recovery claim and does not publish or replay; `IngestionIntentPublisherTest.reconciliationRequiresVerifiedRegistrationAndNeverPublishes` checks both missing registration and successful claim. This is partial M15 evidence: no Redis publication confirmation or reconciliation outcome is established by acquiring a claim. On isolated `d03-v322-redis` (Redis 8.4.6, AOF enabled), one `redis-cli` process sent `XADD d03:v323:waitaof * payload sandbox` then `WAITAOF 1 0 3000` on the same connection; output was stream ID followed by local count 1 and replica count 0, and XRANGE showed the entry. This validates the sandbox command behavior only, not application connection affinity, failure handling, restart durability, ACLs or production approval.

`IngestionPublicationClaimsTest.recoveryRenewalCannotRestoreExpiredOrSupersededOwner` checks renewal of a current recovery claim, tenant mismatch, expiration and takeover on MongoDB; the old token cannot renew after expiry or takeover. This adds partial M15 evidence and does not establish a publication outcome.

The v3.23 claim writes use explicit MongoDB majority write concern. Final Document Service regression for this change: `mvnw.cmd test` with the isolated loopback MongoDB/Redis fixtures and MongoDB failpoint enabled, **92 tests, 0 failures, 0 errors, 0 skipped**, BUILD SUCCESS; log `C:/Users/User/MyProjects/d03-mongo-backup-77cdbc0-v323-20261205/regression-v323-majority.log`. Snapshot: 77cdbc0 plus the v3.23 diff containing this entry; the one-node fixture does not prove multi-node durability or failover. No application WAITAOF confirmation, replay, upload cutover, worker or ACK integration has been established.

## v3.24 publication confirmation — PARTIAL

Snapshot: 53e423b plus this v3.24 diff. `RedisIngestionQueueImpl.enqueueDurably` uses a dedicated, standalone Lettuce native connection with auto-reconnect disabled, executes the existing XADD-containing Lua operation and WAITAOF on that native connection, requires a two-element response and local fsync count >= 1, and treats a pre-existing dedup marker as unconfirmed. No Redis operation occurs inside the MongoDB transaction callback. Unsupported shared, clustered or reconnecting connections fail closed. This path is used by `IngestionIntentPublisher`, not by `UploadServiceImpl`; upload cutover and controlled replay remain disabled.

M15 partial evidence: `RedisIngestionQueueImplTest.durableCandidateUsesDedicatedNonReconnectingConnectionOnAofRedis` verifies a new stream entry and local confirmation and verifies a duplicate is not confirmed; `durableCandidateRejectsSharedConnectionBeforePublishing` and `durableCandidateRejectsAutoReconnectBeforePublishing` verify fail-closed preconditions; `missingAofFailsAfterWriteWithoutClaimingConfirmation` verifies a Redis write may exist when WAITAOF fails. `IngestionPublicationClaimsTest.confirmationRequiresMatchingLiveClaimAndPublicationIdentity` checks tenant, owner, expiry, takeover and conditional confirmation in MongoDB. `IngestionIntentPublisherTest.realMongoAndRedisConfirmOneRegisteredPublication` verifies one confirmed publication across isolated MongoDB and Redis and unchanged extraction attempt/fence counts; publisher unit tests check result ordering and uncertain handling. Claim update uses majority write concern; on MongoDB confirmation error publisher checks the same identity/token with majority read before propagating uncertainty. Absence does not establish rollback.

The full Document Service regression, `mvnw.cmd test` with the isolated MongoDB fixture, MongoDB failpoint, AOF Redis at loopback port 16391 and separate no-AOF Redis at loopback port 16392: **100 tests, 0 failures, 0 errors, 0 skipped**. Log: `C:/Users/User/MyProjects/d03-mongo-backup-53e423b-v324-20261205/regression-v324-final.log`. Single-node MongoDB is not failover evidence. Connection loss after XADD, network response loss, forced reconnect, WAITAOF timeout/local zero, publisher crash/restart, MongoDB confirmation lost response, least-privilege ACL, client pooling behavior under faults and full recovery remain unverified. M15 remains PARTIAL. G03 worker, consumer idempotency, upload cutover and G02 remaining requirements are not complete. This is not final D03 acceptance.

## v3.25 consumer reservation — PARTIAL

`RedisExtractionWorker.reserveMessage` validates source identity and event/logical job, checks durable-registration provenance, uses the existing atomic reservation and reconciles current ownership before returning. It does not start a Redis listener, persist source identity, retrieve S3, extract pages or ACK. Source group and message ID are validated inputs only; durable audit, classification, retry, quarantine and fairness are not implemented. A missing registration returns empty and is not created; lifecycle mismatch rolls back reservation and is propagated for future recovery. No replay or cutover is enabled.

M09 partial evidence: `RedisExtractionWorkerTest.concurrentDuplicateStreamEntriesGrantOnlyOneReservation` inserts two actual Redis Stream entries, starts two callers together and asserts one MongoDB job, one ledger, one attempt/fence and no pages; this start barrier does not prove deterministic transaction overlap. `takeoverPreventsOldWorkerFromCommittingPages` checks stale commit rejection and actual database state. `legacyAndTerminalMessagesCannotCreateReservation` checks no new legacy ledger, preserved terminal page and a later valid call; it does not demonstrate listener queue fairness. M14 partial evidence: `wrongTenantAndDeletingLifecycleNeverReserve` and `missingFutureStaleAndDeletedNeverReserve` check no reservation on those inputs and unchanged counts; security audit and quarantine are absent. Redis entries and MongoDB are real sandbox services, with a one-node MongoDB replica set; no multi-node failover is implied. Current MongoTransactionManager uses default write concern: explicit majority durability for reservation transactions is not yet verified or configured, so the result must not be treated as production-ready durable ownership.

Full Document Service regression on 1ab41b8 plus v3.25 diff: `mvnw.cmd test` with isolated MongoDB, MongoDB fault flag, AOF Redis and no-AOF Redis fixtures: **105 tests, 0 failures, 0 errors, 0 skipped**, BUILD SUCCESS. Log: `C:/Users/User/MyProjects/d03-mongo-backup-1ab41b8-v325-20261205/regression-v325.log`. M05 remains PARTIAL. Publisher recovery, WAITAOF fault cases, G02 retry schedule/restart/network faults, full worker, security obligations and final testing remain open.
