const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");

test("Document and Retrieval scope rejects substituted blobs, modes and adjacent paths", () => {
  const { readFileSync, writeFileSync, mkdtempSync, rmSync } = require("node:fs");
  const { tmpdir } = require("node:os");
  const { join } = require("node:path");
  const gate = ".github/scripts/check-auth-scope.sh";
  const script = readFileSync(gate, "utf8").replaceAll("\r\n", "\n");
  const workflow = readFileSync(".github/workflows/auth-features.yml", "utf8");
  const files = [
    "services/retrieval-service/tests/e2e/kong_chat_driver.py",
    "services/document-service/src/test/node/tenant-delete-authorization.mts",
    "infrastructure/sandbox/test_qwen_cpu_fixture.py",
    "infrastructure/sandbox/qwen_cpu_fixture.py",
    "services/document-service/src/test/java/com/linh/document/services/queue/impl/AutomaticExtractionWorkerTest.java",
    "services/document-service/src/main/java/com/linh/document/services/queue/impl/AutomaticExtractionWorker.java",
    "services/document-service/src/test/java/com/linh/document/services/extraction/impl/CourseVectorSearchLoadIT.java",
    "services/document-service/src/main/java/com/linh/document/services/extraction/impl/CommittedChunkReader.java",
    "services/document-service/src/main/java/com/linh/document/services/extraction/impl/IndexPublication.java",
    "services/document-service/src/main/java/com/linh/document/repository/ExtractionMessageAuditRepository.java",
    "services/document-service/src/test/java/com/linh/document/services/extraction/impl/IndexPublicationIntegrationTest.java",
    "services/document-service/src/main/java/com/linh/document/services/extraction/impl/CourseVectorSearch.java",
    "services/document-service/src/main/java/com/linh/document/controller/VectorSearchController.java",
    "services/document-service/src/test/java/com/linh/document/services/extraction/impl/CourseVectorSearchIntegrationTest.java",
    "services/document-service/src/test/java/com/linh/document/services/extraction/impl/CommittedChunkReaderIntegrationTest.java",
    "services/document-service/.env.example",
    "services/document-service/src/main/java/com/linh/document/configuration/EmbeddingConfiguration.java",
    "services/document-service/src/main/java/com/linh/document/services/embedding/EmbeddingProfile.java",
    "services/document-service/src/main/java/com/linh/document/services/embedding/EmbeddingProvider.java",
    "services/document-service/src/main/java/com/linh/document/services/embedding/OpenAiEmbeddingProvider.java",
    "services/document-service/src/main/java/com/linh/document/services/extraction/impl/VersionedEmbeddingWorker.java",
    "services/document-service/src/main/java/com/linh/document/services/extraction/impl/VersionedVectorStore.java",
    "services/document-service/src/main/resources/application.properties",
    "services/document-service/src/test/java/com/linh/document/configuration/EmbeddingConfigurationTest.java",
    "services/document-service/src/test/java/com/linh/document/services/embedding/OpenAiEmbeddingProviderTest.java",
    "services/document-service/src/test/java/com/linh/document/services/extraction/impl/VersionedEmbeddingWorkerIntegrationTest.java",
    "services/document-service/src/test/java/com/linh/document/services/extraction/impl/VersionedVectorStoreIntegrationTest.java",
    "services/document-service/src/test/java/com/linh/document/services/queue/impl/DurableUploadExtractionIntegrationTest.java",
    "services/retrieval-service/README.md",
    "services/retrieval-service/app/api/routes/health.py",
    "services/retrieval-service/app/api/routes/retrieval.py",
    "services/retrieval-service/app/clients/document_httpx_factory.py",
    "services/retrieval-service/app/clients/document_provider.py",
    "services/retrieval-service/app/main.py",
    "services/retrieval-service/evaluation/README.md",
    "services/retrieval-service/evaluation/review/vi-queries.jsonl",
    "services/retrieval-service/evaluation/review_sheet.py",
    "services/retrieval-service/evaluation/docs/annotation-guidelines.md",
    "services/retrieval-service/evaluation/dataset/models.py",
    "services/retrieval-service/evaluation/dataset/validator.py",
    "services/retrieval-service/evaluation/datasets/synthetic-se-v0.2/authorization_cases.jsonl",
    "services/retrieval-service/evaluation/datasets/synthetic-se-v0.2/corpus.jsonl",
    "services/retrieval-service/evaluation/datasets/synthetic-se-v0.2/documents.jsonl",
    "services/retrieval-service/evaluation/datasets/synthetic-se-v0.2/manifest.json",
    "services/retrieval-service/evaluation/datasets/synthetic-se-v0.2/qrels.jsonl",
    "services/retrieval-service/evaluation/datasets/synthetic-se-v0.2/queries.jsonl",
    "services/retrieval-service/evaluation/datasets/synthetic-se-v0.2/splits.json",
    "services/retrieval-service/evaluation/docs/synthetic-se-v0.2.md",
    "services/retrieval-service/tests/evaluation/test_dataset_v02.py",
    "services/retrieval-service/tests/evaluation/test_vi_review.py",
    "services/retrieval-service/tests/integration/test_retrieval_app_flow.py",
    "contracts/examples/document-vector-search.v1.json",
    "contracts/openapi/retrieval.v1.yaml",
    "services/retrieval-service/app/api/schemas/retrieval.py",
    "services/retrieval-service/app/clients/document_client.py",
    "services/retrieval-service/app/core/errors.py",
    "services/retrieval-service/app/retrieval/service.py",
    "services/retrieval-service/docs/document-provider-contract-provisional.md",
    "services/retrieval-service/tests/contract/test_document_provider_contract.py",
    "services/retrieval-service/tests/contract/test_openapi_validation.py",
    "services/retrieval-service/tests/contract/test_retrieval_contract.py",
    "services/retrieval-service/tests/e2e/chat_driver.py",
    "services/retrieval-service/tests/e2e/test_chat_retrieval_document_flow.py",
    "services/retrieval-service/tests/integration/test_reranked_search_flow.py",
    "services/retrieval-service/tests/unit/test_document_client.py",
    "services/retrieval-service/tests/unit/test_schemas.py",
    "services/chat-service/tests/contract/test_retrieval_contract.py",
  ];
  const dir = mkdtempSync(join(tmpdir(), "auth-scope-"));
  const env = { ...process.env, GIT_INDEX_FILE: join(dir, "index") };
  const git = (...args) => {
    const result = spawnSync("git", args, { encoding: "utf8", env });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  const copy = join(dir, "gate.sh");
  const bash = process.platform === "win32"
    ? join(git("--exec-path"), "..", "..", "..", "bin", "bash.exe")
    : "bash";
  const check = (paths) => spawnSync(bash, [copy], {
    input: paths.join("\n") + "\n", encoding: "utf8", env
  });
  try {
    writeFileSync(copy, script);
    const hash = git("hash-object", "--path=" + gate, gate);
    assert.ok(workflow.includes('git hash-object --no-filters ' + gate + ')" = "' + hash + '"'));
    git("read-tree", "HEAD");
    git("add", "--", ...files);
    const accepted = check(files);
    assert.equal(accepted.status, 0, accepted.stderr || accepted.stdout);
    const file = files[0];
    const blob = git("rev-parse", "HEAD:" + file);
    git("update-index", "--cacheinfo", "100644", git("rev-parse", "HEAD:" + files[1]), file);
    assert.equal(check([file]).status, 1);
    git("update-index", "--cacheinfo", "120000", blob, file);
    assert.equal(check([file]).status, 1);
    assert.equal(check([file + ".other"]).status, 1);
    assert.equal(check(["services/retrieval-service/app/other.py"]).status, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("scope checker accepts auth and rejects unrelated files", { skip: process.platform === "win32" }, () => {
  const check = (input) => spawnSync("bash", [".github/scripts/check-auth-scope.sh"], { input, encoding: "utf8" });
  assert.equal(check("services/auth-service/index.ts\n").status, 0);
  assert.notEqual(check("services/unrelated-service/private.ts\n").status, 0);
  assert.notEqual(check("../outside\n").status, 0);
});

test("D04 scope accepts reviewed paths only", { skip: process.platform === "win32" }, () => {
  const check = (input, reviewed = true) => reviewed
    ? spawnSync("bash", [".github/scripts/check-auth-scope.sh"], { input, encoding: "utf8" })
    : spawnSync("bash", ["-c",
      'git() { echo mismatch; }; export -f git; exec bash .github/scripts/check-auth-scope.sh'],
      { input, encoding: "utf8" });
  for (const file of [
    ".github/workflows/document-chunking.yml",
    "services/document-service/pom.xml",
    "services/document-service/src/main/java/com/linh/document/services/chunking/ChunkingService.java",
    "services/document-service/src/test/resources/chunking/cl100k-golden.json"
  ]) {
    assert.equal(check(file + "\n").status, 0, file);
    assert.notEqual(check(file + "\n", false).status, 0, file);
    assert.notEqual(check(file + ".other\n").status, 0, file);
  }
  assert.notEqual(check("services/document-service/src/main/java/com/linh/document/services/chunking/Unrelated.java\n").status, 0);
});

test("approved integration files require pinned ancestry and exact reviewed content", async () => {
  const { isApprovedIntegrationFile } = await import("../.github/scripts/check-approved-d03-scope.mjs");
  const statuses = [0, 0, 0, 1, 0];
  assert.equal(isApprovedIntegrationFile("infrastructure/gateway/kong/plugins/opa-authorizer/handler.lua", () => statuses.shift()), true);
  for (const result of [[1], [0, 1], [0, 0, 1], [0, 0, 0, 0], [0, 0, 0, 1, 1], [0, 0, 0, null], [0, 0, 0, 1, null]]) {
    const remaining = [...result];
    assert.equal(isApprovedIntegrationFile("services/document-service/file.java", () => remaining.shift()), false);
  }
  for (const file of ["", "../file", "/file", "a\\b", "a//b"])
    assert.equal(isApprovedIntegrationFile(file, () => 0), false);
});

test("integration exception compares the pinned checkpoint with the current tree", async () => {
  const { isApprovedIntegrationFile } = await import("../.github/scripts/check-approved-d03-scope.mjs");
  const commands = [];
  const statuses = [0, 0, 0, 1, 0];
  const file = "infrastructure/gateway/kong/plugins/opa-authorizer/handler.lua";
  assert.equal(isApprovedIntegrationFile(file, (args) => { commands.push(args); return statuses.shift(); }), true);
  assert.deepEqual(commands.at(-1).slice(-2), ["--", ":(literal)" + file]);
  assert.equal(commands.at(-1).includes("HEAD"), true);
});

test("workflow pins gate implementations before executing them", () => {
  const { readFileSync } = require("node:fs");
  const YAML = require("yaml");
  const workflow = YAML.parse(readFileSync(".github/workflows/auth-features.yml", "utf8"));
  const scope = workflow.jobs["auth-features"].steps.find((step) => step.name === "Enforce Auth and Actor dependency scope").run;
  const execution = scope.indexOf("bash .github/scripts/check-auth-scope.sh");
  assert.ok(execution > 0);
  for (const file of ["check-auth-scope.sh", "check-approved-d03-scope.mjs"])
    assert.ok(scope.indexOf("git hash-object --no-filters .github/scripts/" + file) > 0 &&
      scope.indexOf("git hash-object --no-filters .github/scripts/" + file) < execution);
  const checkerBlob = spawnSync("git", ["rev-parse", "HEAD:.github/scripts/check-approved-d03-scope.mjs"], { encoding: "utf8" });
  assert.equal(checkerBlob.status, 0);
  assert.ok(scope.includes(checkerBlob.stdout.trim()));
  assert.ok(scope.includes("set -euo pipefail"));
});

test("P1 recovery exception requires the exact pinned checkpoint and explicit paths", async () => {
  const { isApprovedIntegrationFile } = await import("../.github/scripts/check-approved-d03-scope.mjs");
  const file = "services/document-service/src/main/java/com/linh/document/services/queue/impl/PendingExtractionRecovery.java";
  const calls = [];
  const status = (args) => {
    calls.push(args);
    if (args[0] === "diff") return args[3] === "c33e144b3dcb774f07dba9dcfc4e882692212a61" ? 1 :
      args[3] === "cf608f15a05140944c885a25bb0d1083b2d73258" ? 1 : 0;
    return 0;
  };
  assert.equal(isApprovedIntegrationFile(file, status), true);
  assert.ok(calls.some((args) => args.includes("7e01dbbdf0e2c6dd2c802be3224f091c7aacfd5b")));
  assert.equal(isApprovedIntegrationFile(file + ".other", status), false);
  assert.equal(isApprovedIntegrationFile(file, (args) =>
    args.includes("7e01dbbdf0e2c6dd2c802be3224f091c7aacfd5b") ? 1 : status(args)), false);
});

test("authorized expired-prepared recovery test is an exact-path exception", async () => {
  const { isApprovedIntegrationFile } = await import("../.github/scripts/check-approved-d03-scope.mjs");
  const file = "services/document-service/src/test/java/com/linh/document/services/extraction/impl/ExtractionReservationServiceTest.java";
  const commands = [];
  const statuses = [0, 0, 0, 0, 0, 0, 1, 1];
  assert.equal(isApprovedIntegrationFile(file, (args) => { commands.push(args); return statuses.shift(); }), true);
  assert.ok(commands.some((args) => args.includes("7e01dbbdf0e2c6dd2c802be3224f091c7aacfd5b")));
  assert.equal(isApprovedIntegrationFile(file + ".other", () => 0), false);
});

test("SEC01 dependency exceptions require exact reviewed blobs", { skip: process.platform === "win32" }, () => {
  const files = ["apps/web/package.json", "apps/web/package-lock.json", "services/tenant-service/package.json", "services/tenant-service/services/tenant.service.ts", "services/tenant-service/test/public-tenant-course.integration.test.ts"];
  const check = (file, blob) => spawnSync("bash", ["-c",
    'git() { if [[ "$1" == ls-files ]]; then printf "100644 %s 0\\t%s\\n" "$SEC01_TEST_BLOB" "$4"; elif [[ "$1" == diff ]]; then return 0; else return 1; fi; }; export -f git; exec bash .github/scripts/check-auth-scope.sh'],
    { input: file + "\n", encoding: "utf8", env: { ...process.env, SEC01_TEST_BLOB: blob } });
  for (const file of files) {
    const hash = spawnSync("git", ["hash-object", "--path=" + file, file], { encoding: "utf8" });
    assert.equal(hash.status, 0);
    assert.equal(check(file, hash.stdout.trim()).status, 0, file);
    assert.notEqual(check(file, "0000000000000000000000000000000000000000").status, 0, file);
    assert.notEqual(check(file + ".other", hash.stdout.trim()).status, 0, file);
  }
});

test("frontend PR exceptions accept any reviewed blob and reject other content", { skip: process.platform === "win32" }, () => {
  const { readFileSync } = require("node:fs");
  const script = readFileSync(".github/scripts/check-auth-scope.sh", "utf8");
  const pins = [...script.matchAll(/^ {8}(apps\/web\/[^)]+)\) fe01_blobs="([0-9a-f ]+)" ;;$/gm)].map((m) => [m[1], m[2].split(" ")]);
  assert.ok(pins.some(([file]) => file === "apps/web/.env.example"));
  const check = (file, blob) => spawnSync("bash", ["-c",
    'git() { if [[ "$1" == ls-files ]]; then printf "100644 %s 0\\t%s\\n" "$FE01_TEST_BLOB" "$4"; elif [[ "$1" == diff ]]; then return 0; else return 1; fi; }; export -f git; exec bash .github/scripts/check-auth-scope.sh'],
    { input: file + "\n", encoding: "utf8", env: { ...process.env, FE01_TEST_BLOB: blob } });
  for (const [file, blobs] of pins) {
    assert.ok(blobs.length >= 1 && blobs.every((blob) => /^[0-9a-f]{40}$/.test(blob)), file);
    for (const blob of blobs) assert.equal(check(file, blob).status, 0, file);
    const rejected = check(file, "0000000000000000000000000000000000000000");
    assert.notEqual(rejected.status, 0, file);
    assert.match(rejected.stdout, /Unreviewed frontend content/);
    assert.notEqual(check(file + ".other", blobs[0]).status, 0, file);
  }
  assert.notEqual(check("apps/web/src/unreviewed.ts", pins[0][1][0]).status, 0);
});

test("Person 04 chat exceptions require exact reviewed blobs", { skip: process.platform === "win32" }, () => {
  const files = [".github/workflows/chat-service.yml", ".github/workflows/retrieval-service.yml", "contracts/openapi/tenant-chat-quota.v1.yaml", "services/chat-service/app/ai/answer_validator.py", "services/chat-service/app/ai/llm/base.py", "services/chat-service/app/ai/llm/errors.py", "services/chat-service/app/ai/llm/factory.py", "services/chat-service/app/ai/llm/providers/another_provider.py", "services/chat-service/app/ai/llm/providers/openai_provider.py", "services/chat-service/app/ai/llm/schemas.py", "services/chat-service/app/ai/pipeline.py", "services/chat-service/app/ai/prompts/loader.py", "services/chat-service/app/ai/refusal_policy.py", "services/chat-service/app/api/controllers/chat_controller.py", "services/chat-service/app/api/controllers/llm_controller.py", "services/chat-service/app/api/error_handlers.py", "services/chat-service/app/api/middleware/request_id.py", "services/chat-service/app/api/middleware/request_logging.py", "services/chat-service/app/api/routes/health.py", "services/chat-service/app/api/routes/llm.py", "services/chat-service/app/core/constants.py", "services/chat-service/app/core/exceptions.py", "services/chat-service/app/core/logging.py", "services/chat-service/app/core/pagination.py", "services/chat-service/app/domain/entities/chat_operation.py", "services/chat-service/app/domain/entities/conversation.py", "services/chat-service/app/domain/entities/inference_usage.py", "services/chat-service/app/domain/enums/conversation_status.py", "services/chat-service/app/domain/enums/message_role.py", "services/chat-service/app/domain/exceptions.py", "services/chat-service/app/domain/repositories/chat_operation_repository.py", "services/chat-service/app/domain/repositories/conversation_repository.py", "services/chat-service/app/domain/repositories/feedback_repository.py", "services/chat-service/app/domain/repositories/message_repository.py", "services/chat-service/app/domain/repositories/usage_repository.py", "services/chat-service/app/domain/value_objects/tenant_context.py", "services/chat-service/app/evaluation/README.md", "services/chat-service/app/evaluation/cli.py", "services/chat-service/app/evaluation/dataset.py", "services/chat-service/app/evaluation/dataset_loader.py", "services/chat-service/app/evaluation/docs/labeling_guideline.md", "services/chat-service/app/evaluation/metrics/answer_relevance.py", "services/chat-service/app/evaluation/metrics/faithfulness.py", "services/chat-service/app/evaluation/metrics/refusal_accuracy.py", "services/chat-service/app/evaluation/metrics/summary.py", "services/chat-service/app/evaluation/ports.py", "services/chat-service/app/evaluation/report.py", "services/chat-service/app/evaluation/reporters/csv_reporter.py", "services/chat-service/app/evaluation/reporters/json_reporter.py", "services/chat-service/app/evaluation/docs/rubric.md", "services/chat-service/app/evaluation/runner.py", "services/chat-service/app/integrations/database/session.py", "services/chat-service/app/integrations/database/unit_of_work.py", "services/chat-service/app/integrations/final_authority.py", "services/chat-service/app/integrations/tenant_authorization/client.py", "services/chat-service/app/integrations/tenant_authorization/schemas.py", "services/chat-service/app/main.py", "services/chat-service/app/observability/audit.py", "services/chat-service/app/observability/metrics.py", "services/chat-service/app/observability/tracing.py", "services/chat-service/app/providers/base.py", "services/chat-service/app/providers/openai_compatible.py", "services/chat-service/app/repositories/mongodb/chat_operation_repository.py", "services/chat-service/app/repositories/mongodb/conversation_repository.py", "services/chat-service/app/repositories/mongodb/usage_repository.py", "services/chat-service/app/schemas/chat/request.py", "services/chat-service/app/schemas/chat/response.py", "services/chat-service/app/schemas/common.py", "services/chat-service/app/schemas/conversation/response.py", "services/chat-service/app/schemas/feedback/response.py", "services/chat-service/app/schemas/llm.py", "services/chat-service/app/services/conversation_service.py", "services/chat-service/app/services/errors.py", "services/chat-service/app/services/llm_service.py", "services/chat-service/scripts/postgres_backfill.py", "services/chat-service/scripts/reconcile_operations.py", "services/chat-service/scripts/run_evaluation.py", "services/chat-service/scripts/seed_evaluation_data.py", "services/chat-service/tests/conftest.py", "services/chat-service/tests/evaluation/test_dataset.py", "services/chat-service/tests/evaluation/test_metrics.py", "services/chat-service/tests/evaluation/test_report_cli.py", "services/chat-service/tests/evaluation/test_runner.py", "services/chat-service/tests/integration/test_chat_authorization.py", "services/chat-service/tests/integration/test_chat_final_component.py", "services/chat-service/tests/integration/test_chat_idempotency.py", "services/chat-service/tests/integration/test_chat_usage_quota_mongo.py", "services/chat-service/tests/integration/test_mongodb_principal_isolation.py", "services/chat-service/tests/integration/test_postgres_backfill_mongo.py", "services/chat-service/tests/unit/test_chat_authorization_policy.py", "services/chat-service/tests/unit/test_chat_controller_idempotency.py", "services/chat-service/tests/unit/test_chat_operation_repository.py", "services/chat-service/tests/unit/test_chat_usage_quota.py", "services/chat-service/tests/unit/test_final_authority_setting.py", "services/chat-service/tests/unit/test_generate.py", "services/chat-service/tests/unit/test_hardening_fixes.py", "services/chat-service/tests/unit/test_health.py", "services/chat-service/tests/unit/test_llm_adapter.py", "services/chat-service/tests/unit/test_observability_metrics.py", "services/chat-service/tests/unit/test_pagination.py", "services/chat-service/tests/unit/test_postgres_backfill.py", "services/chat-service/tests/unit/test_tenant_authorization_client.py", "services/retrieval-service/README.md"];
  const check = (file, blob) => spawnSync("bash", ["-c",
    'git() { if [[ "$1" == ls-files ]]; then printf "100644 %s 0\\t%s\\n" "$P04_TEST_BLOB" "$4"; elif [[ "$1" == diff ]]; then return 0; else return 1; fi; }; export -f git; exec bash .github/scripts/check-auth-scope.sh'],
    { input: file + "\n", encoding: "utf8", env: { ...process.env, P04_TEST_BLOB: blob } });
  for (const file of files) {
    const hash = spawnSync("git", ["hash-object", "--path=" + file, file], { encoding: "utf8" });
    assert.equal(hash.status, 0);
    assert.equal(check(file, hash.stdout.trim()).status, 0, file);
    assert.notEqual(check(file, "0000000000000000000000000000000000000000").status, 0, file);
  }
});

test("Reranker variant B retrieval exceptions require exact reviewed blobs", { skip: process.platform === "win32" }, () => {
  const files = ["services/retrieval-service/.env.example", "services/retrieval-service/app/core/config.py", "services/retrieval-service/app/observability/metrics.py", "services/retrieval-service/app/retrieval/reranker.py", "services/retrieval-service/evaluation/README.md", "services/retrieval-service/evaluation/reranking/__init__.py", "services/retrieval-service/evaluation/reranking/ab.py", "services/retrieval-service/evaluation/reranking/cli.py", "services/retrieval-service/pyproject.toml", "services/retrieval-service/tests/evaluation/test_reranking_ab.py", "services/retrieval-service/tests/unit/test_reranker.py", "services/retrieval-service/uv.lock"];
  const check = (file, blob) => spawnSync("bash", ["-c",
    'git() { if [[ "$1" == ls-files ]]; then printf "100644 %s 0\\t%s\\n" "$RRB_TEST_BLOB" "$4"; elif [[ "$1" == diff ]]; then return 0; else return 1; fi; }; export -f git; exec bash .github/scripts/check-auth-scope.sh'],
    { input: file + "\n", encoding: "utf8", env: { ...process.env, RRB_TEST_BLOB: blob } });
  for (const file of files) {
    const hash = spawnSync("git", ["hash-object", "--path=" + file, file], { encoding: "utf8" });
    assert.equal(hash.status, 0);
    assert.equal(check(file, hash.stdout.trim()).status, 0, file);
    assert.notEqual(check(file, "0000000000000000000000000000000000000000").status, 0, file);
  }
});

test("D08 phase 1 citation retry exceptions require exact reviewed blobs", { skip: process.platform === "win32" }, () => {
  const files = ["services/chat-service/app/evaluation/datasets/synthetic-chat-v0.1/hard_cases.jsonl", "services/chat-service/app/evaluation/datasets/synthetic-chat-v0.1/manifest.json", "services/chat-service/app/evaluation/docs/dataset_card.md", "services/chat-service/tests/unit/test_citation_retry.py", "services/chat-service/tests/unit/test_refusal_without_citation.py", "services/chat-service/app/ai/pipeline.py", "services/chat-service/app/observability/metrics.py"];
  const check = (file, blob) => spawnSync("bash", ["-c",
    'git() { if [[ "$1" == ls-files ]]; then printf "100644 %s 0\\t%s\\n" "$D08_TEST_BLOB" "$4"; elif [[ "$1" == diff ]]; then return 0; else return 1; fi; }; export -f git; exec bash .github/scripts/check-auth-scope.sh'],
    { input: file + "\n", encoding: "utf8", env: { ...process.env, D08_TEST_BLOB: blob } });
  for (const file of files) {
    const hash = spawnSync("git", ["hash-object", "--path=" + file, file], { encoding: "utf8" });
    assert.equal(hash.status, 0);
    assert.equal(check(file, hash.stdout.trim()).status, 0, file);
    assert.notEqual(check(file, "0000000000000000000000000000000000000000").status, 0, file);
  }
});

test("Chat inference pricing exceptions require exact reviewed blobs", { skip: process.platform === "win32" }, () => {
  const files = ["services/chat-service/app/services/pricing.py", "services/chat-service/tests/unit/test_pricing.py", "services/chat-service/tests/integration/test_chat_idempotency.py"];
  const check = (file, blob) => spawnSync("bash", ["-c",
    'git() { if [[ "$1" == ls-files ]]; then printf "100644 %s 0\\t%s\\n" "$PRC_TEST_BLOB" "$4"; elif [[ "$1" == diff ]]; then return 0; else return 1; fi; }; export -f git; exec bash .github/scripts/check-auth-scope.sh'],
    { input: file + "\n", encoding: "utf8", env: { ...process.env, PRC_TEST_BLOB: blob } });
  for (const file of files) {
    const hash = spawnSync("git", ["hash-object", "--path=" + file, file], { encoding: "utf8" });
    assert.equal(hash.status, 0);
    assert.equal(check(file, hash.stdout.trim()).status, 0, file);
    assert.notEqual(check(file, "0000000000000000000000000000000000000000").status, 0, file);
  }
});

test("Chat tenant quota v1 consumer exceptions require exact reviewed blobs", { skip: process.platform === "win32" }, () => {
  const files = ["services/chat-service/app/integrations/tenant_authorization/errors.py", "services/chat-service/tests/unit/test_tenant_quota_consume.py", "services/chat-service/app/api/controllers/chat_controller.py", "services/chat-service/app/integrations/tenant_authorization/client.py"];
  const check = (file, blob) => spawnSync("bash", ["-c",
    'git() { if [[ "$1" == ls-files ]]; then printf "100644 %s 0\\t%s\\n" "$TQ_TEST_BLOB" "$4"; elif [[ "$1" == diff ]]; then return 0; else return 1; fi; }; export -f git; exec bash .github/scripts/check-auth-scope.sh'],
    { input: file + "\n", encoding: "utf8", env: { ...process.env, TQ_TEST_BLOB: blob } });
  for (const file of files) {
    const hash = spawnSync("git", ["hash-object", "--path=" + file, file], { encoding: "utf8" });
    assert.equal(hash.status, 0);
    assert.equal(check(file, hash.stdout.trim()).status, 0, file);
    assert.notEqual(check(file, "0000000000000000000000000000000000000000").status, 0, file);
  }
});

test("Chat v1 system prompt exceptions require exact reviewed blobs", { skip: process.platform === "win32" }, () => {
  const files = ["services/chat-service/app/ai/prompts/versions/v1/system.md", "services/chat-service/tests/unit/test_rag_answer_provenance.py"];
  const check = (file, blob) => spawnSync("bash", ["-c",
    'git() { if [[ "$1" == ls-files ]]; then printf "100644 %s 0\\t%s\\n" "$SP_TEST_BLOB" "$4"; elif [[ "$1" == diff ]]; then return 0; else return 1; fi; }; export -f git; exec bash .github/scripts/check-auth-scope.sh'],
    { input: file + "\n", encoding: "utf8", env: { ...process.env, SP_TEST_BLOB: blob } });
  for (const file of files) {
    const hash = spawnSync("git", ["hash-object", "--path=" + file, file], { encoding: "utf8" });
    assert.equal(hash.status, 0);
    assert.equal(check(file, hash.stdout.trim()).status, 0, file);
    assert.notEqual(check(file, "0000000000000000000000000000000000000000").status, 0, file);
  }
});

test("Chat conversation exceptions require exact reviewed blobs", { skip: process.platform === "win32" }, () => {
  const files = ["services/chat-service/tests/unit/test_llm_invalid_response_retry.py", "services/chat-service/app/ai/conversational.py", "services/chat-service/app/ai/prompts/versions/v1/chat.md", "services/chat-service/app/ai/follow_up.py", "services/chat-service/app/ai/prompts/versions/v1/rewrite.md", "services/chat-service/tests/unit/test_follow_up.py", "services/chat-service/tests/integration/test_follow_up.py", "services/chat-service/app/ai/llm/fallback.py", "services/chat-service/tests/unit/test_llm_fallback.py", "services/chat-service/tests/unit/test_conversational.py", "test/chat-contract.test.js"];
  const check = (file, blob) => spawnSync("bash", ["-c",
    'git() { if [[ "$1" == ls-files ]]; then printf "100644 %s 0\\t%s\\n" "$CONV_TEST_BLOB" "$4"; elif [[ "$1" == diff ]]; then return 0; else return 1; fi; }; export -f git; exec bash .github/scripts/check-auth-scope.sh'],
    { input: file + "\n", encoding: "utf8", env: { ...process.env, CONV_TEST_BLOB: blob } });
  for (const file of files) {
    const hash = spawnSync("git", ["hash-object", "--path=" + file, file], { encoding: "utf8" });
    assert.equal(hash.status, 0);
    assert.equal(check(file, hash.stdout.trim()).status, 0, file);
    assert.notEqual(check(file, "0000000000000000000000000000000000000000").status, 0, file);
  }
});

test("Chat DBML exception requires the exact reviewed blob", { skip: process.platform === "win32" }, () => {
  const file = "services/chat-service/database/schema.dbml";
  const check = (blob) => spawnSync("bash", ["-c",
    'git() { if [[ "$1" == ls-files ]]; then printf "100644 %s 0\\t%s\\n" "$DBML_TEST_BLOB" "$4"; elif [[ "$1" == diff ]]; then return 0; else return 1; fi; }; export -f git; exec bash .github/scripts/check-auth-scope.sh'],
    { input: file + "\n", encoding: "utf8", env: { ...process.env, DBML_TEST_BLOB: blob } });
  const hash = spawnSync("git", ["hash-object", "--path=" + file, file], { encoding: "utf8" });
  assert.equal(hash.status, 0);
  assert.equal(check(hash.stdout.trim()).status, 0);
  assert.notEqual(check("0000000000000000000000000000000000000000").status, 0);
});
