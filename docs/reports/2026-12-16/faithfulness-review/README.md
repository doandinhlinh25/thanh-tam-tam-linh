# Faithfulness review — AI-proposed labels

This directory publishes the requested review of
`faithfulness-review-pack-2026-12-14.zip`. It does not replace the original run,
dataset, observations or benchmark metrics.

- [Completed CSV](faithfulness_labels_completed.csv): original 17 answered rows;
  only claims_supported and claims_total populated.
- [Claim-by-claim decisions](claim_review.json): explicit counting rules and
  individual supported/unsupported decisions.
- [Citation mapping](citation_mapping.json): cited chunk IDs and mapping status.
- [Analysis and limitations](error_analysis.md): two unsupported claims and
  the reviewer/calibration limitations.
- [Manifest](review_manifest.json): source/output SHA-256, scope and validation.

Proposed result: 54/56 supported claims (96.43%), 17/17 answered rows labelled.
These are **single-review AI labels**, not independently calibrated human labels.
No inter-rater agreement or blind-review status is claimed. For q-007, q-008 and
q-019, numeric citation mapping is inferred from first-occurrence order because
the supplied observations do not contain explicit citation_index metadata.
Confirm these mappings and perform independent calibration before treating the
score as an accepted benchmark result. The q-017 modality decision is explicitly
conservative and also needs calibration.

Publication scope is these review artifacts only. No source code, frontend,
dataset, runner output or other feature branch is changed. The original ZIP is
not uploaded. The local .gitattributes preserves artifact bytes across Git
checkouts so the recorded output SHA-256 values remain valid, including the
CSV's UTF-8 BOM and line endings.
