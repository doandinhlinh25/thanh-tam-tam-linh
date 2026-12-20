# Linh implementation, 2026-12-19

## Problem statement
“Tận dụng code hiện có, không triển khai lại những chức năng đã hoàn thành.” Course materials must reach authorized learners only after complete indexing.

## Goals and non-goals
Connect verified ingestion stages, fence stale workers, exercise Variant A and evaluation. Leave other owners' APIs, real data and variants B/C alone.

## Requirements
Confirmed by CODEX_LINH_IMPLEMENTATION.md §§1–7 and AGENTS.md. Reuse D03/D04/D05, require approved contracts and current authorization, never synthesize READY. Proposed interim work is a read-only extraction-to-chunk adapter and isolated HTTP client lifecycle. No assumption of an approved vector profile.

## Options and trade-offs
Port D05 once accessible. Recreating the missing store would risk incompatible generation and quota semantics. Standalone integration tests can cover durable boundaries now, without exposing a speculative API.

## Recommendation
Use a consistent Mongo snapshot, existing tokenizer and existing HTTP adapters. Keep production closed pending owner evidence.

## Edge cases
Reject mixed operations, missing audit, stale or deleted documents, provider failure, revoked access and split leakage.

## Acceptance criteria
See plan §8. Distinguish replica-set tests, HTTP fixtures and synthetic results from live deployment.

## Unresolved decisions
Linh needs to supply D05 source and the approved index profile. Document and Tenant must confirm delete and search contracts. Thanh Tâm must review labels and citation E2E.
