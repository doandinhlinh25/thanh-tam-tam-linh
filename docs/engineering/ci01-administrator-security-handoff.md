# CI01 administrator and security handoff

## Enforcement activation

The repository changes provide CI checks. GitHub repository rules and ownership
settings require an administrator and cannot be established by a workflow
running with a read-only token.

1. Merge the reviewed CI01 changes through the normal protected-branch process.
2. In Settings → Rules → Rulesets, create or update the active branch ruleset
   targeting the default branch. Require a pull request, independent approvals,
   dismissal of stale approvals, approval of the most recent reviewable push,
   and resolution of conversations. Restrict bypass to the designated emergency
   administrators and record any bypass.
3. Require status checks from the GitHub Actions app and require branches to be
   up to date before merging. Select the actual successful check names from a
   current PR run for ci-required, auth-features, gateway-auth, frontend,
   operations and document-r1. Verify each check is emitted for PRs targeting
   main. Never accept a skipped, neutral or missing check as evidence of tests.
4. Where available, require the trusted CI workflow through an organization
   ruleset selecting the reviewed workflow from a protected repository/ref.
   Protect the source workflow, verifier, policy scripts, tests and ownership
   rules with mandatory security-owner review. A status check name alone can
   be reproduced by a modified PR workflow. If trusted workflow enforcement is
   unavailable, record the gap and require an independent reviewer to inspect
   workflow and verifier changes before merge. Do not represent this fallback
   as equivalent enforcement.
5. Record the ruleset ID, target, enforcement state, trusted workflow ref,
   required check identities and app IDs. Verify with a controlled PR that a
   failing check and an unapproved workflow change prevent merge. Record
   evidence and the administrator responsible for activation.

The verifier binds PR checks to the tested merge commit, its base and head,
repository, PR number, run ID and attempt. Re-run on a changed head or base and
inspect the actual checkout and completed run before accepting evidence. Push
and dispatch runs establish their own checkout identity and do not replace PR
checks.

## Security remediation

The local npm audit returned 12 findings across the full dependency tree
(4 critical, 4 high, 4 moderate). The production audit returned 7
(2 critical, 3 high, 2 moderate). These are unresolved dependency findings,
not a clean security result. Audit results are time-sensitive. Re-run
`npm audit --json` and `npm audit --omit=dev --json` against the committed
lockfile before acceptance.

Assign the dependency owner to review affected runtime packages including
Mongoose, MongoDB, Joi, body-parser and Nodemailer. Review the major-version
changes recommended for mongodb-memory-server and Nodemailer separately with
their owners. Assess transitive overrides and compatibility before updating
the lockfile. Run the applicable Auth, Tenant, Document, gateway and full
regression suites after remediation. Record advisory IDs, affected versions,
fix versions, test results and any time-limited risk acceptance with an owner
and review date. Do not mark findings resolved without a fresh audit.

The administrator must also review Actions permissions, disable unneeded
write permissions for fork PRs, and confirm protected environments and secrets
are unavailable to untrusted PR code. Review third-party action references
and pin reviewed immutable SHAs according to repository policy. Do not use
pull_request_target to execute PR code with privileged credentials.


## Observed repository settings

The GitHub API returned active ruleset 25712741, Protect main, targeting
the default branch. It currently requires one approval and dismisses stale
reviews. It does not list required status checks, code-owner review, last-push
approval, or conversation resolution. The repository-role bypass permits
pull-request bypass. The legacy branch-protection endpoint returned 404.

Administrator action is required on ruleset 25712741. After CI01 produces
successful PR checks, add the verified check identities and their GitHub
Actions integration IDs, require up-to-date branches, enable code-owner and
last-push review and conversation resolution, and review the bypass actor.
Configure the protected trusted workflow source where organization rulesets
support it. Capture the resulting ruleset and verify a failing controlled PR
before declaring enforcement active. No settings were changed by CI01.
## Audit inventory on 2026-12-16

| Package | Severity | Affected range | Suggested fix | Advisory or dependency |
|---|---|---|---|---|
| body-parser | high | 2.0.0 - 2.3.0 | Available | https://github.com/advisories/GHSA-27r3-jxmh-p828 |
| follow-redirects | high | 1.16.0 - 1.16.1 | Available | https://github.com/advisories/GHSA-mrwp-f3q8-3g9p |
| joi | high | 17.1.1 - 17.13.8 | Available | https://github.com/advisories/GHSA-4528-x5fx-h6hg |
| minimatch | moderate | 7.0.0 - 11.0.7 | Available | https://github.com/advisories/GHSA-g3hv-75wg-m249, https://github.com/advisories/GHSA-c859-jr93-m5j4 |
| mongodb | critical | 3.3.3 - 7.9.0-dev.20261119.sha.37e6a04c | mongodb-memory-server 12.0.0 | https://github.com/advisories/GHSA-qmhq-mh7j-xr7c, https://github.com/advisories/GHSA-77w5-j825-v4qm, https://github.com/advisories/GHSA-c5cf-gf4q-92vj |
| mongodb-memory-server | critical | 6.3.3 - 10.4.3 \|\| 11.3.0-beta.1 - 11.5.0 | mongodb-memory-server 12.0.0 | mongodb-memory-server-core |
| mongodb-memory-server-core | critical | 6.3.3 - 10.4.3 \|\| 11.3.0-beta.1 - 11.5.0 | mongodb-memory-server 12.0.0 | mongodb |
| mongoose | critical | 0.0.3 - 0.0.6 \|\| 5.7.6 - 9.11.4 | Available | https://github.com/advisories/GHSA-25v4-hrwm-qj9f, https://github.com/advisories/GHSA-xfcm-rmv3-crmq, https://github.com/advisories/GHSA-5554-xpxf-j3jr, mongodb |
| nodemailer | high | <=10.1.3 | nodemailer 10.6.7 | https://github.com/advisories/GHSA-mm7p-fcc7-pg87, https://github.com/advisories/GHSA-c7w3-x93f-qmm8, https://github.com/advisories/GHSA-vvjj-xcjg-gr5g, https://github.com/advisories/GHSA-268h-hp4c-crq3, https://github.com/advisories/GHSA-wqvq-jvpq-h66f, https://github.com/advisories/GHSA-rcmh-qjqh-p98v, https://github.com/advisories/GHSA-p6gq-j5cr-w38f, https://github.com/advisories/GHSA-8m3c-c648-2xjj, https://github.com/advisories/GHSA-wmmp-3585-3rmp, https://github.com/advisories/GHSA-2x7j-588g-ccc2, https://github.com/advisories/GHSA-cc9r-2j5m-2m83, https://github.com/advisories/GHSA-6vj9-mwq6-2f5v, https://github.com/advisories/GHSA-8vvx-rff5-p5rq, https://github.com/advisories/GHSA-v53p-9fqp-m79j, https://github.com/advisories/GHSA-r7g4-qg5f-qqm2, https://github.com/advisories/GHSA-39m8-27wv-hr27, https://github.com/advisories/GHSA-8c8m-p3m8-cjg8, https://github.com/advisories/GHSA-m943-m63m-w62w, https://github.com/advisories/GHSA-85x2-q946-cp5h, https://github.com/advisories/GHSA-4ffr-jq9g-5ffx, https://github.com/advisories/GHSA-g73g-hqqh-jr95, https://github.com/advisories/GHSA-4g23-2xm8-66gc |
| nodemon | moderate | >=3.1.12 | Available | minimatch |
| qs | moderate | 6.7.0 - 6.16.0 | Available | https://github.com/advisories/GHSA-6pq8-jhm2-2vcw |
| semver | moderate | 6.0.0 - 6.3.1 \|\| 7.0.0 - 7.8.5 | Available | https://github.com/advisories/GHSA-rfgr-cjwv-66j6, https://github.com/advisories/GHSA-rfgr-cjwv-66j6 |

Dependency owners must validate the suggested versions and record remediation or time-limited risk acceptance. These results describe the unchanged baseline lockfile.
