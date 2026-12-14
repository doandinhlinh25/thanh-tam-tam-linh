# Actor/Session dependency integration

- Status: approved scope by user dependency-handoff request,2026-11-30.
- Own branch feat/duy-tam-actor-session-handoff-20261130 from Auth PR17 head6ac48a1.
- Integrate Actor PR18 e0d0065 by scoped no-commit cherry-pick, preserving all original branches.
- Resolve only root script and Auth env-example conflicts by retaining both sets of entries.
- Add synthetic MFA configuration to Actor fixture; production Auth identity/session business logic unchanged.
- Verify real session revoke/logout/logout-all/expiry and membership API revoke against unexpired existing
  references through both no-cookie consumer audiences. Keep another session/actor allowed as appropriate.
- Clarify Auth JSON-body timeout as dependency503 rather than malformed-response503 and test delayed body.
- Publish canonical contract1.0.1, dependency handoff, credentials, error and deadline semantics.
- Run full Node/build/typecheck and Document Java checks. Supply integration branch/commit and CI evidence.
- No main/Linh/PR-head merge, frontend change, real secret/data migration or production deploy.
