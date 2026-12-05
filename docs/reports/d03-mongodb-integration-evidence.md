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
| `services/document-service/src/main/java/com/linh/document/services/queue/impl/RedisExtractionWorker.java` | Chưa port | ADAPT | Cần đối chiếu main và tích hợp từng phần |
| `services/document-service/src/main/java/com/linh/document/services/queue/impl/RedisIngestionQueueImpl.java` | `services/document-service/src/main/java/com/linh/document/services/queue/impl/RedisIngestionQueueImpl.java` | ADAPT | Cần đối chiếu main và tích hợp từng phần |
| `services/document-service/src/main/java/com/linh/document/services/storage/IDocumentObjectStore.java` | `services/document-service/src/main/java/com/linh/document/services/storage/IDocumentObjectStore.java` | ADAPT | Cần đối chiếu main và tích hợp từng phần |
| `services/document-service/src/main/java/com/linh/document/services/storage/impl/S3DocumentObjectStoreImpl.java` | `services/document-service/src/main/java/com/linh/document/services/storage/impl/S3DocumentObjectStoreImpl.java` | ADAPT | Cần đối chiếu main và tích hợp từng phần |
| `services/document-service/src/main/java/com/linh/document/utils/IngestionJobIds.java` | `services/document-service/src/main/java/com/linh/document/utils/IngestionJobIds.java` | ADAPT | Cần đối chiếu main và tích hợp từng phần |
| `services/document-service/src/main/resources/application.properties` | `services/document-service/src/main/resources/application.properties` | ADAPT | Cần đối chiếu main và tích hợp từng phần |
| `services/document-service/src/test/java/com/linh/document/services/extraction/impl/DocumentExtractionProcessorTest.java` | Chưa port | REIMPLEMENT_MONGODB | SQL cũ cần thay bằng MongoDB; kiểm tra target nếu có |
| `services/document-service/src/test/java/com/linh/document/services/extraction/impl/PdfBoxTextExtractorTest.java` | `services/document-service/src/test/java/com/linh/document/services/extraction/impl/PdfBoxTextExtractorTest.java` | REUSE | Đã port parser/fixture; đối chiếu mã trong worktree |
| `services/document-service/src/test/java/com/linh/document/services/queue/impl/RedisExtractionWorkerTest.java` | Chưa port | ADAPT | Cần đối chiếu main và tích hợp từng phần |
| `services/document-service/src/test/java/com/linh/document/services/queue/impl/RedisIngestionQueueImplTest.java` | `services/document-service/src/test/java/com/linh/document/services/queue/impl/RedisIngestionQueueImplTest.java` | ADAPT | Cần đối chiếu main và tích hợp từng phần |
| `services/document-service/src/test/resources/fonts/NotoSans.ttf` | `services/document-service/src/test/resources/fonts/NotoSans.ttf` | REUSE | Đã port parser/fixture; đối chiếu mã trong worktree |
| `services/document-service/src/test/resources/fonts/OFL.txt` | `services/document-service/src/test/resources/fonts/OFL.txt` | REUSE | Đã port parser/fixture; đối chiếu mã trong worktree |

## Mandatory gate inventory

Specific requirements must be mapped to assertions before acceptance. PARTIAL entries cite limited evidence; targeted tests do not establish complete gates.

| Gate | Requirement | Test / assertion / environment | Snapshot | Status | Missing evidence |
|---|---|---|---|---|---|
| T01 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T02 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T03 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T04 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T05 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T06 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T07 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T08 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T09 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T10 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T11 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T12 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T13 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T14 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T15 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T16 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T17 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T18 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T19 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T20 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T21 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T22 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T23 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T24 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T25 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T26 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T27 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T28 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T29 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T30 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| T31 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| ACL01 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| ACL02 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| ACL03 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| ACL04 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| ACL05 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| ACL06 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| ACL07 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| ACL08 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| ACL09 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| ACL10 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| ACL11 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| ACL12 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| ACL13 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| ACL14 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| ACL15 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| ACL16 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| ACL17 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| H01 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| H02 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| H03 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| H04 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| H05 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| H06 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| H07 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| A01 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| A02 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| A03 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| A04 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| A05 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| A06 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| A07 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| A08 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| A09 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| A10 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| A11 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| A12 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| A13 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| A14 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| A15 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| A16 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| A17 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| P01 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| P02 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| P03 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| P04 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| P05 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| P06 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| P07 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| P08 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| P09 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| P10 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| P11 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| P12 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| P13 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| P14 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| P15 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| P16 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| P17 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| P18 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| P19 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| P20 | Requires mapping to approved gate definition | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| M01 | Replica set and transaction configuration | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| M02 | Collection and index initialization idempotent | ExtractedPagesRepositoryTest initialization twice; d03fault single-node | 365ca45 + working tree | PARTIAL | Full gate evidence and final commit |
| M03 | Unique pages audit attempts identities | ExtractedPagesRepositoryTest and ExtractionAttemptsRepositoryTest partial identities | 365ca45 + working tree | PARTIAL | Full gate evidence and final commit |
| M04 | Multi-document transaction rollback | ExtractedPagesRepositoryTest rollback fixture | 365ca45 + working tree | PARTIAL | Full gate evidence and final commit |
| M05 | Lifecycle race and page persistence | ExtractionReservationServiceTest.lifecycleMutationConflictsWithOverlappingExtractionTransaction: independent MongoDB sessions, stale transaction and VERSION/DELETING/DELETED writes; verifies write conflict, no pages and unchanged attempt/job | 07aacf8 + working tree; MongoDB single-node replica set | PARTIAL | Remaining lifecycle races, failover and final commit evidence |
| M06 | Transient transaction retry | ExtractionReservationServiceTest MongoDB failCommand once | 365ca45 + working tree | PARTIAL | Full gate evidence and final commit |
| M07 | Unknown commit reconciliation | ExtractionCommitServiceTest simulated application response loss only | 365ca45 + working tree | PARTIAL | Full gate evidence and final commit |
| M08 | MongoDB restart durability | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| M09 | Worker fencing and concurrent processing | ExtractionReservationServiceTest.staleSnapshotTransactionCannotCommitAfterTakeover and extractionCommitWinsOverlappingStaleTakeover: independent overlapping transactions, opposite winners, actual attempt/job/pages assertions; expiredRenewalCompetesWithTakeoverWithoutRevivingOldOwner: concurrent requests after expiry | bcf49c5 + v3.22 working tree; isolated MongoDB 7 single-node replica set | PARTIAL | Race C at the expiry boundary, deterministic concurrent initial reservation, worker integration and multi-node failover remain unverified |
| M10 | Document ID mapping | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| M11 | BSON size and resource limits | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| M12 | No SQL runtime dependency | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |
| M13 | Upload and job regression | MongoDocumentsRepositoryTest loopback fixture | 365ca45 + working tree | PARTIAL | Full gate evidence and final commit |
| M14 | Tenant isolation | ExtractedPagesRepositoryTest scoped records | 365ca45 + working tree | PARTIAL | Full gate evidence and final commit |
| M15 | Publication intent and Redis reconciliation | IngestionPublicationClaimsTest.recoveryClaimHasOneOwnerAndExpiredClaimCanBeTakenOverWithoutReplay: competing recovery claims, tenant isolation, expiry takeover and unchanged uncertain state on isolated MongoDB 7 | bcf49c5 + v3.22 working tree | PARTIAL | Recovery is not wired into publisher; confirmation, Redis reconciliation, restart, WAITAOF and controlled replay remain unverified |
| M16 | Primary failover | Not yet mapped | 365ca45 + working tree | UNVERIFIED | Full gate evidence and final commit |

## v3.22 continuation

Backup `d03-mongo-backup-bcf49c5-v322-20261205` contains a verified complete Git bundle, a HEAD archive and a SHA-256 manifest. MongoDB fixture `d03-v322-mongo` is an isolated one-node replica set; it is not failover evidence. Redis fixture `d03-v322-redis` uses a separate AOF container. The recovery claim only grants a MongoDB reconciliation lease and does not publish, replay, confirm Redis persistence or activate a worker. M05 remains PARTIAL. Race C coverage starts after lease expiry and does not establish the precise expiry-boundary race. The full D03 implementation, gate mapping and 31-file disposition remain incomplete.

Regression on v3.22 working tree: `services/document-service/mvnw.cmd test`, with `DOCUMENT_PAGES_TEST_MONGODB_URI` and `DOCUMENT_TEST_MONGODB_URI` pointed at isolated loopback MongoDB, `DOCUMENT_MONGO_FAULT_TEST=true`, and `P03_REDIS_PORT=16391`: **90 tests, 0 failures, 0 errors, 0 skipped**, BUILD SUCCESS. Log: `C:/Users/User/MyProjects/d03-mongo-backup-bcf49c5-v322-20261205/regression-v322.log`. Test additions are mapped to M09 and M15 above; this result is not D03 final acceptance.
