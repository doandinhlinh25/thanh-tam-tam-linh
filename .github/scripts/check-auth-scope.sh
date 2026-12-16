#!/usr/bin/env bash
set -euo pipefail
while IFS= read -r file; do
  case "$file" in
    infrastructure/sandbox/compose.yaml|infrastructure/sandbox/.env.example|infrastructure/sandbox/runtime-credentials.mjs|infrastructure/sandbox/verify-mongo.mjs|scripts/sandbox-env.mjs|services/document-service/src/test/java/com/linh/document/services/business/DocumentOperationsMongoTest.java|test/sandbox-config.test.js)
      case "$file" in
        infrastructure/sandbox/compose.yaml) fixture_blob=d788343a4e53d03f50b802e97ef88a0f4d2baffa ;;
        infrastructure/sandbox/.env.example) fixture_blob=c41397e9a89b798bc9462040f26babffce2231e9 ;;
        infrastructure/sandbox/runtime-credentials.mjs) fixture_blob=e116b79cc2651dc74b36b779c0b15ab86bf4c660 ;;
        infrastructure/sandbox/verify-mongo.mjs) fixture_blob=d17f4661f40934c3e9433c0fccceb099fbf8e82f ;;
        scripts/sandbox-env.mjs) fixture_blob=7faacac0f1d40660e722e61159575021ad6d6b4f ;;
        services/document-service/src/test/java/com/linh/document/services/business/DocumentOperationsMongoTest.java) fixture_blob=e0e4d3f495601c4268f7776ce1b12a9358851efe ;;
        test/sandbox-config.test.js) fixture_blob=ba3b501357956063a1f363a5f9190afa2c969278 ;;
      esac
      if [[ "$(git ls-files --stage -- "$file")" != "100644 $fixture_blob 0"$'\t'"$file" ]] ||
         ! git diff --quiet -- "$file"; then
        echo "Unreviewed CI fixture content: $file"; exit 1
      fi ;;
    .github/CODEOWNERS)
      if [[ "$(git ls-files --stage -- "$file")" != "100644 46211f5be049a086d3d7e757cc40b39d290c95f7 0"$'\t'"$file" ]] ||
         ! git diff --quiet -- "$file"; then
        echo "Unreviewed CODEOWNERS content: $file"; exit 1
      fi ;;
    # SEC01 files require exact reviewed regular-file blobs in the index and working tree.
    apps/web/package.json|apps/web/package-lock.json|services/tenant-service/package.json|services/tenant-service/services/tenant.service.ts|services/tenant-service/test/public-tenant-course.integration.test.ts)
      case "$file" in
        apps/web/package.json) sec01_blob=7ce1f4038524f6ac8cb81c1eb596dfd0ed40b5fc ;;
        apps/web/package-lock.json) sec01_blob=041df68de6c76e41199c4b7c663d3bf7525eeb91 ;;
        services/tenant-service/package.json) sec01_blob=48ef2fb29554d5d62dc64fe09c9ed3bfd33250f8 ;;
        services/tenant-service/services/tenant.service.ts) sec01_blob=0cbbc3c7f3f4a7ec5f597a130f1efaee30e9aed8 ;;
        services/tenant-service/test/public-tenant-course.integration.test.ts) sec01_blob=80725a2b677d4d8b5016d28954de9af33610066c ;;
      esac
      if [[ "$(git ls-files --stage -- "$file" 2>/dev/null)" != "100644 $sec01_blob 0"$'\t'"$file" ]] ||
         ! git diff --quiet -- "$file"; then
        echo "Unreviewed SEC01 content: $file"; exit 1
      fi ;;
    # Exact reviewed D04 blobs remain valid after squash or rebase.
    .github/workflows/document-chunking.yml|services/document-service/pom.xml|services/document-service/src/main/java/com/linh/document/configuration/ChunkingServiceConfiguration.java|services/document-service/src/main/java/com/linh/document/services/chunking/ChunkSource.java|services/document-service/src/main/java/com/linh/document/services/chunking/ChunkTokenizer.java|services/document-service/src/main/java/com/linh/document/services/chunking/ChunkingConfiguration.java|services/document-service/src/main/java/com/linh/document/services/chunking/ChunkingService.java|services/document-service/src/main/java/com/linh/document/services/chunking/Cl100kTokenizer.java|services/document-service/src/main/java/com/linh/document/services/chunking/DocumentChunk.java|services/document-service/src/test/java/com/linh/document/configuration/ChunkingServiceConfigurationTest.java|services/document-service/src/test/java/com/linh/document/services/chunking/ChunkingServiceConfigurationTest.java|services/document-service/src/test/java/com/linh/document/services/chunking/ChunkingServiceTest.java|services/document-service/src/test/java/com/linh/document/services/chunking/TokenizerGoldenTest.java|services/document-service/src/test/resources/chunking/cl100k-golden.json|services/document-service/src/test/resources/chunking/generate_golden.py)
      case "$file" in
        .github/workflows/document-chunking.yml) d04_blob=21f60d750d2707a299e2bc050d968f6750695edd ;;
        services/document-service/pom.xml) d04_blob=ff7854e19de0319119d55c3e57c4da876f693803 ;;
        services/document-service/src/main/java/com/linh/document/configuration/ChunkingServiceConfiguration.java) d04_blob=cc867e7740fa20c5377a25a2d8b80364d8505d14 ;;
        services/document-service/src/main/java/com/linh/document/services/chunking/ChunkSource.java) d04_blob=4b83d9790dd541ce9790fa6f43de96adcffef768 ;;
        services/document-service/src/main/java/com/linh/document/services/chunking/ChunkTokenizer.java) d04_blob=388f5541e061137fe46b4f161e5f10e6d5152c0a ;;
        services/document-service/src/main/java/com/linh/document/services/chunking/ChunkingConfiguration.java) d04_blob=0d9ad7c57fe4fdaa683b1e58ee460dcdc5b4d94c ;;
        services/document-service/src/main/java/com/linh/document/services/chunking/ChunkingService.java) d04_blob=9852197f573afc3c2c178db8dc9315273d56b49f ;;
        services/document-service/src/main/java/com/linh/document/services/chunking/Cl100kTokenizer.java) d04_blob=a917da39707384deed878a384c81ee144290fccd ;;
        services/document-service/src/main/java/com/linh/document/services/chunking/DocumentChunk.java) d04_blob=25ba30d6e760a0dceccee65259f38e9b0252b288 ;;
        services/document-service/src/test/java/com/linh/document/configuration/ChunkingServiceConfigurationTest.java) d04_blob=822bf00b6458afa228d4a1f406c00edd82e22ccf ;;
        services/document-service/src/test/java/com/linh/document/services/chunking/ChunkingServiceConfigurationTest.java) d04_blob=e789100c0afc21ccb9add22f683f3e8da841533a ;;
        services/document-service/src/test/java/com/linh/document/services/chunking/ChunkingServiceTest.java) d04_blob=ee3822bf74a91fa0fee29881217deacb2bc3ca63 ;;
        services/document-service/src/test/java/com/linh/document/services/chunking/TokenizerGoldenTest.java) d04_blob=581776d8bb6453d6d3304600943d7995086b187c ;;
        services/document-service/src/test/resources/chunking/cl100k-golden.json) d04_blob=aff378f19c800bf4a95fa6d5e22ed9186090520c ;;
        services/document-service/src/test/resources/chunking/generate_golden.py) d04_blob=03331c3d9d22ca735da590f2b0486e1ae66306a4 ;;
      esac
      if [[ "$(git ls-tree HEAD -- "$file" 2>/dev/null)" != "100644 blob $d04_blob"$'\t'"$file" ]]; then
        echo "Unreviewed D04 content: $file"; exit 1
      fi ;;

    contracts/openapi/evaluation-management.v1.yaml|contracts/examples/evaluation-management.v1.json|services/chat-service/app/api/controllers/evaluation_controller.py|services/chat-service/app/repositories/mongodb/evaluation_repository.py|services/chat-service/app/schemas/evaluation.py|services/chat-service/app/services/evaluation_*.py|services/chat-service/scripts/evaluation_migrate.py|services/chat-service/tests/contract/test_evaluation_contract.py|services/chat-service/tests/unit/test_evaluation_metrics.py|services/chat-service/tests/integration/test_evaluation_management.py) ;;
    contracts/openapi/personal-documents.v1.yaml|contracts/examples/personal-documents.v1.json|services/tenant-service/routes/internal.route.ts|services/tenant-service/validates/internal.validate.ts|services/tenant-service/controllers/internal.controller.ts) ;;
    services/document-service/src/main/java/com/linh/document/services/business/PersonalDocument*.java|services/document-service/src/main/java/com/linh/document/services/authorization/PersonalDocumentAuthorizationGateway.java|services/document-service/src/main/java/com/linh/document/controller/PersonalDocument*.java|services/document-service/src/main/java/com/linh/document/configuration/PersonalDocumentConfiguration.java|services/document-service/src/test/java/com/linh/document/services/business/PersonalDocumentMongoTest.java|services/document-service/src/test/java/com/linh/document/controller/PersonalDocumentHttpTest.java|services/document-service/src/test/java/com/linh/document/services/storage/impl/S3DocumentObjectStoreImplTest.java) ;;
    services/auth-service/*|contracts/openapi/auth-account.v1.yaml|contracts/examples/auth-registration.v1.json|docs/*|AGENTS.md|.agents/skills/brainstorm/SKILL.md|.agents/skills/cook/SKILL.md|.agents/skills/plan/SKILL.md|.agents/skills/review/SKILL.md|.agents/skills/scout/SKILL.md|.agents/skills/test/SKILL.md|test/auth-features.integration.ts|test/platform.integration.ts|package.json|package-lock.json|.github/workflows/auth-features.yml) ;;
    .github/scripts/check-auth-scope.sh|apps/web/*|.github/scripts/classify-ci-changes.mjs|.github/scripts/verify-ci-candidate.mjs|.github/workflows/document-r1.yml|.github/workflows/ci-required.yml|.github/workflows/frontend.yml|test/ci-change-classification.test.js) ;;
    infrastructure/local-auth/*) ;;
    contracts/openapi/dashboard.v1.yaml|contracts/openapi/document-operations.v1.yaml|contracts/openapi/management-actor.v1.yaml|contracts/openapi/reporting-authorization.v1.yaml|contracts/openapi/chat.yaml|contracts/openapi/document.v1.yaml|contracts/openapi/tenant-authorization.v1.yaml|contracts/examples/dashboard-feedback-document-operations.v1.json|scripts/operations-migrate.mjs|test/operations.integration.ts|test/operations-config.test.js|.github/workflows/backend-operations.yml|infrastructure/operations/compose.yaml) ;;
    services/tenant-service/routes/reporting.route.ts|services/tenant-service/services/reporting-authorization.service.ts|services/tenant-service/helpers/reporting-http.helper.ts|services/tenant-service/helpers/auth.helper.ts) ;;
    services/chat-service/app/domain/entities/message.py|services/chat-service/app/repositories/mongodb/message_repository.py|services/chat-service/app/services/chat_service.py|services/chat-service/tests/unit/test_chat_service.py|services/document-service/src/main/java/com/linh/document/utils/IngestionJobIds.java|services/document-service/src/test/java/com/linh/document/services/authorization/ReportingAuthorizationGatewayTest.java) ;;
    services/chat-service/app/api/controllers/feedback*|services/chat-service/app/api/router.py|services/chat-service/app/core/config.py|services/chat-service/app/domain/entities/feedback.py|services/chat-service/app/repositories/mongodb/feedback_repository.py|services/chat-service/app/schemas/feedback/request.py|services/chat-service/app/services/feedback*|services/chat-service/tests/contract/test_chat_routes_contract.py|services/chat-service/tests/contract/test_actor_delegation_contract.py|services/chat-service/tests/integration/test_feedback_review.py|services/chat-service/tests/integration/test_mongodb_repository.py|services/chat-service/scripts/mongodb_migrate.py|services/chat-service/.env.example|services/chat-service/README.md) ;;
    services/document-service/src/main/java/com/linh/document/controller/DocumentOperationsController.java|services/document-service/src/main/java/com/linh/document/controller/IngestionWorkerController.java|services/document-service/src/main/java/com/linh/document/configuration/DocumentOperationsCors.java|services/document-service/src/main/java/com/linh/document/services/authorization/ReportingAuthorizationGateway.java|services/document-service/src/main/java/com/linh/document/services/business/DocumentOperationsService.java|services/document-service/src/main/java/com/linh/document/services/business/IngestionLifecycleService.java|services/document-service/src/main/java/com/linh/document/services/queue/IngestionOutboxDispatcher.java|services/document-service/src/main/java/com/linh/document/services/storage/*|services/document-service/src/main/java/com/linh/document/services/storage/impl/S3DocumentObjectStoreImpl.java|services/document-service/src/main/java/com/linh/document/exception/DocumentErrorHandler.java|services/document-service/src/test/java/com/linh/document/services/business/DocumentOperationsMongoTest.java) ;;
    infrastructure/gateway/kong/kong.yml|infrastructure/gateway/compose.yaml|infrastructure/gateway/.env.example|infrastructure/gateway/README.md|infrastructure/gateway/test/compose.yaml|infrastructure/gateway/test/mongo-init.js|infrastructure/node/compose.yaml|infrastructure/node/.env.example|scripts/gateway-auth.mjs|test/gateway-auth-config.test.js|test/gateway-auth.e2e.mjs|test/gateway-auth-response.mjs|contracts/examples/gateway-auth.v1.json|.github/workflows/gateway-auth.yml) ;;
    contracts/openapi/actor-delegation.v1.yaml|contracts/examples/actor-delegation.v1.json|test/actor-delegation.integration.ts) ;;
    services/tenant-service/.env.example|services/tenant-service/README.md|services/tenant-service/index.ts|services/tenant-service/*/actor-delegation.*|services/tenant-service/*/internal/actor-delegation.*|services/tenant-service/dto/request/actor-delegation.request.ts) ;;
    test/gateway-tenant-course-config.test.js|test/gateway-tenant-course.e2e.mjs|test/gateway-tenant-course-auth-probe.mjs|test/helpers/gateway-https-client.mjs|infrastructure/gateway/test/mongo-fault.js) ;;
    contracts/openapi/tenant-course.v1.yaml|contracts/examples/tenant-course.v1.json|test/tenant-course-contract.test.js|test/helpers/tenant-course-contract.cjs|test/tenant-course.integration.ts) ;;
    services/tenant-service/configs/public-tenant-course.config.ts|services/tenant-service/controllers/public-tenant-course.controller.ts|services/tenant-service/dto/request/public-tenant-course.request.ts|services/tenant-service/dto/response/public-tenant-course.response.ts|services/tenant-service/exceptions/public-tenant-course.exception.ts|services/tenant-service/helpers/public-tenant-course.helper.ts) ;;
    services/tenant-service/middlewares/public-tenant-course.middleware.ts|services/tenant-service/repositories/public-tenant-course.repository.ts|services/tenant-service/routes/public-tenant-course.route.ts|services/tenant-service/services/public-tenant-course.service.ts|services/tenant-service/test/public-tenant-course.test.ts|services/tenant-service/test/public-tenant-course.integration.test.ts) ;;
    services/document-service/.env.example|services/document-service/README.md|services/document-service/src/main/resources/application.properties|services/document-service/src/*/java/com/linh/document/services/authorization/*DelegatedCourseAuthorizationGateway*|services/document-service/src/main/java/com/linh/document/services/authorization/AuthorizedActor.java) ;;
  .github/scripts/check-auth-scope.sh|.github/scripts/check-approved-d03-scope.mjs|test/ci-approved-d03-scope.test.js|scripts/gateway-auth-cleanup.mjs|test/gateway-auth-cleanup.test.js|.github/workflows/gateway-auth.yml) ;;
  *) if ! node .github/scripts/check-approved-d03-scope.mjs "$file"; then
       echo "Outside dependency scope: $file"; exit 1
     fi ;;
  esac
done
