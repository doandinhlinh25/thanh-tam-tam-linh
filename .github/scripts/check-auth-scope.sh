#!/usr/bin/env bash
set -euo pipefail
while IFS= read -r file; do
  case "$file" in
    # Person 04 chat-service closure files require exact reviewed regular-file blobs in the index and working tree.
    .github/workflows/chat-service.yml|.github/workflows/retrieval-service.yml|contracts/openapi/tenant-chat-quota.v1.yaml|services/chat-service/app/ai/answer_validator.py|services/chat-service/app/ai/llm/base.py|services/chat-service/app/ai/llm/errors.py|services/chat-service/app/ai/llm/factory.py|services/chat-service/app/ai/llm/providers/another_provider.py|services/chat-service/app/ai/llm/providers/openai_provider.py|services/chat-service/app/ai/llm/schemas.py|services/chat-service/app/ai/pipeline.py|services/chat-service/app/ai/prompts/loader.py|services/chat-service/app/ai/refusal_policy.py|services/chat-service/app/api/controllers/chat_controller.py|services/chat-service/app/api/controllers/llm_controller.py|services/chat-service/app/api/error_handlers.py|services/chat-service/app/api/middleware/request_id.py|services/chat-service/app/api/middleware/request_logging.py|services/chat-service/app/api/routes/health.py|services/chat-service/app/api/routes/llm.py|services/chat-service/app/core/constants.py|services/chat-service/app/core/exceptions.py|services/chat-service/app/core/logging.py|services/chat-service/app/core/pagination.py|services/chat-service/app/domain/entities/chat_operation.py|services/chat-service/app/domain/entities/conversation.py|services/chat-service/app/domain/entities/inference_usage.py|services/chat-service/app/domain/enums/conversation_status.py|services/chat-service/app/domain/enums/message_role.py|services/chat-service/app/domain/exceptions.py|services/chat-service/app/domain/repositories/chat_operation_repository.py|services/chat-service/app/domain/repositories/conversation_repository.py|services/chat-service/app/domain/repositories/feedback_repository.py|services/chat-service/app/domain/repositories/message_repository.py|services/chat-service/app/domain/repositories/usage_repository.py|services/chat-service/app/domain/value_objects/tenant_context.py|services/chat-service/app/evaluation/README.md|services/chat-service/app/evaluation/cli.py|services/chat-service/app/evaluation/dataset.py|services/chat-service/app/evaluation/dataset_loader.py|services/chat-service/app/evaluation/docs/labeling_guideline.md|services/chat-service/app/evaluation/metrics/answer_relevance.py|services/chat-service/app/evaluation/metrics/faithfulness.py|services/chat-service/app/evaluation/metrics/refusal_accuracy.py|services/chat-service/app/evaluation/metrics/summary.py|services/chat-service/app/evaluation/ports.py|services/chat-service/app/evaluation/report.py|services/chat-service/app/evaluation/reporters/csv_reporter.py|services/chat-service/app/evaluation/reporters/json_reporter.py|services/chat-service/app/evaluation/docs/rubric.md|services/chat-service/app/evaluation/runner.py|services/chat-service/app/integrations/database/session.py|services/chat-service/app/integrations/database/unit_of_work.py|services/chat-service/app/integrations/final_authority.py|services/chat-service/app/integrations/tenant_authorization/client.py|services/chat-service/app/integrations/tenant_authorization/schemas.py|services/chat-service/app/main.py|services/chat-service/app/observability/audit.py|services/chat-service/app/observability/metrics.py|services/chat-service/app/observability/tracing.py|services/chat-service/app/providers/base.py|services/chat-service/app/providers/openai_compatible.py|services/chat-service/app/repositories/mongodb/chat_operation_repository.py|services/chat-service/app/repositories/mongodb/conversation_repository.py|services/chat-service/app/repositories/mongodb/usage_repository.py|services/chat-service/app/schemas/chat/request.py|services/chat-service/app/schemas/chat/response.py|services/chat-service/app/schemas/common.py|services/chat-service/app/schemas/conversation/response.py|services/chat-service/app/schemas/feedback/response.py|services/chat-service/app/schemas/llm.py|services/chat-service/app/services/conversation_service.py|services/chat-service/app/services/errors.py|services/chat-service/app/services/llm_service.py|services/chat-service/scripts/postgres_backfill.py|services/chat-service/scripts/reconcile_operations.py|services/chat-service/scripts/run_evaluation.py|services/chat-service/scripts/seed_evaluation_data.py|services/chat-service/tests/conftest.py|services/chat-service/tests/evaluation/test_dataset.py|services/chat-service/tests/evaluation/test_metrics.py|services/chat-service/tests/evaluation/test_report_cli.py|services/chat-service/tests/evaluation/test_runner.py|services/chat-service/tests/integration/test_chat_authorization.py|services/chat-service/tests/integration/test_chat_final_component.py|services/chat-service/tests/integration/test_chat_idempotency.py|services/chat-service/tests/integration/test_chat_usage_quota_mongo.py|services/chat-service/tests/integration/test_mongodb_principal_isolation.py|services/chat-service/tests/integration/test_postgres_backfill_mongo.py|services/chat-service/tests/unit/test_chat_authorization_policy.py|services/chat-service/tests/unit/test_chat_controller_idempotency.py|services/chat-service/tests/unit/test_chat_operation_repository.py|services/chat-service/tests/unit/test_chat_usage_quota.py|services/chat-service/tests/unit/test_final_authority_setting.py|services/chat-service/tests/unit/test_generate.py|services/chat-service/tests/unit/test_hardening_fixes.py|services/chat-service/tests/unit/test_health.py|services/chat-service/tests/unit/test_llm_adapter.py|services/chat-service/tests/unit/test_observability_metrics.py|services/chat-service/tests/unit/test_pagination.py|services/chat-service/tests/unit/test_postgres_backfill.py|services/chat-service/tests/unit/test_tenant_authorization_client.py|services/retrieval-service/README.md)
      case "$file" in
        .github/workflows/chat-service.yml) p04_blob=4202fc661c779f71a2da6806d6d113d383e013bd ;;
        .github/workflows/retrieval-service.yml) p04_blob=32e47ee6a22b188bfe20edae03029b64ef458245 ;;
        contracts/openapi/tenant-chat-quota.v1.yaml) p04_blob=bef783f383716309481000d028fc0ee9a940b69c ;;
        services/chat-service/app/ai/answer_validator.py) p04_blob=2efd35b1e2c38dfc9333839be9f7b979e4bf442e ;;
        services/chat-service/app/ai/llm/base.py) p04_blob=c84d8b5918c696df16479bea2058b51f3f6a96ce ;;
        services/chat-service/app/ai/llm/errors.py) p04_blob=73a632476c3a9e5610a75b7f2c754f7ca1fb2acd ;;
        services/chat-service/app/ai/llm/factory.py) p04_blob=ecc06c82b542a9af79dfee886359adf26c837604 ;;
        services/chat-service/app/ai/llm/providers/another_provider.py) p04_blob=b99e69fb84dd5e7086b8988feddd53e1dd63b1d8 ;;
        services/chat-service/app/ai/llm/providers/openai_provider.py) p04_blob=f2abec74fcdba4bb68e34563e349fede9d5b7e11 ;;
        services/chat-service/app/ai/llm/schemas.py) p04_blob=bd08741d8b6fd93544716ca9b8473396b43068bd ;;
        services/chat-service/app/ai/pipeline.py) p04_blob=8838d7f86d5e46ff6fe40b534ad3512c651fe6ac ;;
        services/chat-service/app/ai/prompts/loader.py) p04_blob=353fe1ccf9b84051feb5cba7e3831fd32540b6ba ;;
        services/chat-service/app/ai/refusal_policy.py) p04_blob=3414554c31aebcbedd048845788faa17031c505d ;;
        services/chat-service/app/api/controllers/chat_controller.py) p04_blob=9b895cb15119edfcb28c4b31d7b3aa8d07e0657d ;;
        services/chat-service/app/api/controllers/llm_controller.py) p04_blob=05d77c27c87ce778c6091de33a3860920aecd3fe ;;
        services/chat-service/app/api/error_handlers.py) p04_blob=e70ddbe33ba09714495e3e24863d3c58a55df66e ;;
        services/chat-service/app/api/middleware/request_id.py) p04_blob=aa07e2d9df252670adba94c28d662edc3b660008 ;;
        services/chat-service/app/api/middleware/request_logging.py) p04_blob=5f720580fbc0e57a3fa2a0222a61030c76180b1f ;;
        services/chat-service/app/api/routes/health.py) p04_blob=c4cc269fda060acc3234d23cf4236f182fde5c9e ;;
        services/chat-service/app/api/routes/llm.py) p04_blob=d4f76b618b21a635bbc5811382b2ddcbf86aca4a ;;
        services/chat-service/app/core/constants.py) p04_blob=842672aabeec2a3ca51897153122d53324689525 ;;
        services/chat-service/app/core/exceptions.py) p04_blob=37d191e03985cadea70ab198af18967da4e435d3 ;;
        services/chat-service/app/core/logging.py) p04_blob=5b8395fa5cdd7c55dbc691eb9890cc1f7b951a4f ;;
        services/chat-service/app/core/pagination.py) p04_blob=4f9ff98f2e3f3e708a7fc150548b19a3ff3b5476 ;;
        services/chat-service/app/domain/entities/chat_operation.py) p04_blob=ea3687933f9807e8a6ac2d375f9e2d6158713921 ;;
        services/chat-service/app/domain/entities/conversation.py) p04_blob=f15b2097600182ef226593e2f9c37730a462d5b5 ;;
        services/chat-service/app/domain/entities/inference_usage.py) p04_blob=c6c5ae9faaae2d8948d7802fa5ed8c9a7efddb3f ;;
        services/chat-service/app/domain/enums/conversation_status.py) p04_blob=3c01f2664dbecd9bdee606a94e2018a92ee241c8 ;;
        services/chat-service/app/domain/enums/message_role.py) p04_blob=2c06562f85b301412432ea7065f6bc0ae99e9d8d ;;
        services/chat-service/app/domain/exceptions.py) p04_blob=cf52e828f9d20c63a09de99bee116be98b67dc83 ;;
        services/chat-service/app/domain/repositories/chat_operation_repository.py) p04_blob=c43949c3be2654ff7622e6ae8c6b1567e8a49a2a ;;
        services/chat-service/app/domain/repositories/conversation_repository.py) p04_blob=eb0199fee02da2fc9c213c6709440e9b61824898 ;;
        services/chat-service/app/domain/repositories/feedback_repository.py) p04_blob=7df4210d5a53509b151e9c5d55ad08ff0e94e5d2 ;;
        services/chat-service/app/domain/repositories/message_repository.py) p04_blob=2115e67452e5234011d1131ac777c34e1efafca2 ;;
        services/chat-service/app/domain/repositories/usage_repository.py) p04_blob=1f4e55678f80e812f489dc742056b53f1eec5890 ;;
        services/chat-service/app/domain/value_objects/tenant_context.py) p04_blob=45b18453a3c646ef86288f5aa8ae3d9c63f4d04e ;;
        services/chat-service/app/evaluation/README.md) p04_blob=23417f16fb4ff832c2802393cb5c06e0c2d5bfab ;;
        services/chat-service/app/evaluation/cli.py) p04_blob=b294decbc264e8a57c4d66e7ee6559a12aca1a59 ;;
        services/chat-service/app/evaluation/dataset.py) p04_blob=3b221b0e656fbf35e013e5a992f419136ba42942 ;;
        services/chat-service/app/evaluation/dataset_loader.py) p04_blob=b70367116415bd31824eab4cc14dd515428d0f2e ;;
        services/chat-service/app/evaluation/docs/labeling_guideline.md) p04_blob=10b3da016800ca4eb41d92681d85ef7bc425b068 ;;
        services/chat-service/app/evaluation/metrics/answer_relevance.py) p04_blob=0293dc1e74584a45513acac9047742088289b450 ;;
        services/chat-service/app/evaluation/metrics/faithfulness.py) p04_blob=567b5c24b5b2cab587067063e7344c8c2c1907d2 ;;
        services/chat-service/app/evaluation/metrics/refusal_accuracy.py) p04_blob=d88468016ba98679031874f45003901b76e260e0 ;;
        services/chat-service/app/evaluation/metrics/summary.py) p04_blob=f743229c80d6679d561d091893e49600b6c9c71a ;;
        services/chat-service/app/evaluation/ports.py) p04_blob=7b50be374137c0632877c3a03d5d8694447c2c7d ;;
        services/chat-service/app/evaluation/report.py) p04_blob=61e1355172b7fc36e106d1c12e80c27482b1a91b ;;
        services/chat-service/app/evaluation/reporters/csv_reporter.py) p04_blob=1cc747906adf262c452bf7f18cc6c2c7a036a1fd ;;
        services/chat-service/app/evaluation/reporters/json_reporter.py) p04_blob=f3645c1fcabbf6c64b88eb6b00efd6d7e17f5e62 ;;
        services/chat-service/app/evaluation/docs/rubric.md) p04_blob=62c4232d4f0483b5a57fe437017cf37d58044026 ;;
        services/chat-service/app/evaluation/runner.py) p04_blob=10c2923bc5277c78d7f5f86b6cb2eeb15aea246e ;;
        services/chat-service/app/integrations/database/session.py) p04_blob=57e0fa864454e068a5aa424722d9e63f29f9329e ;;
        services/chat-service/app/integrations/database/unit_of_work.py) p04_blob=ff4816f368e5541e6f13bafe7018cadff09b9e88 ;;
        services/chat-service/app/integrations/final_authority.py) p04_blob=f30c3264da1d9d56d4751813ef639508c6eefa89 ;;
        services/chat-service/app/integrations/tenant_authorization/client.py) p04_blob=c79f2a49a9e95ea5e61d30156077c27cdcf9c698 ;;
        services/chat-service/app/integrations/tenant_authorization/schemas.py) p04_blob=7347985f91f8b7500d467e9e5338559f5547d054 ;;
        services/chat-service/app/main.py) p04_blob=3bdd3933af9e90554d26b8de6bf17334b3d2342f ;;
        services/chat-service/app/observability/audit.py) p04_blob=72a9b548407318968beaebdab13e6643150fe8f9 ;;
        services/chat-service/app/observability/metrics.py) p04_blob=1e8a0aff8230417677788b8f3c775efbc00c371f ;;
        services/chat-service/app/observability/tracing.py) p04_blob=491c8d8c695094ddce8d3a0f9aa95c1de55f451a ;;
        services/chat-service/app/providers/base.py) p04_blob=aa50b6a229089c8e01ab4fbb9e939f85c5a6ebfa ;;
        services/chat-service/app/providers/openai_compatible.py) p04_blob=7a8eee9045f4accaa0a29814649bfa28ad0f1834 ;;
        services/chat-service/app/repositories/mongodb/chat_operation_repository.py) p04_blob=d099cb560cf04489a6b4f4df1cbf3231055e4376 ;;
        services/chat-service/app/repositories/mongodb/conversation_repository.py) p04_blob=8c67d847e5eb29e59120d84d1b78501d8285eb72 ;;
        services/chat-service/app/repositories/mongodb/usage_repository.py) p04_blob=85ab9ff528b7e423a2af259d107c30a181e41476 ;;
        services/chat-service/app/schemas/chat/request.py) p04_blob=f0071de846f20dd05923186e9a0db9121a59d9d6 ;;
        services/chat-service/app/schemas/chat/response.py) p04_blob=7dbe77ee32ceea0dd5f884286b4f217e56fa9be1 ;;
        services/chat-service/app/schemas/common.py) p04_blob=17ba16984084e4439112eb6f2ff62a6809a3477e ;;
        services/chat-service/app/schemas/conversation/response.py) p04_blob=e8a2b79a1ed71d8cc1d8a8adcab808d9674b8f80 ;;
        services/chat-service/app/schemas/feedback/response.py) p04_blob=abf61527f250b4de18aea23139ed9bd5d9feed92 ;;
        services/chat-service/app/schemas/llm.py) p04_blob=5b05fbe5b1fe73b00a62fca32289110f693150b7 ;;
        services/chat-service/app/services/conversation_service.py) p04_blob=a4fb01ad4607f0dd00c65dae553db7f158dcc46e ;;
        services/chat-service/app/services/errors.py) p04_blob=05532102825ccc99959ec4816bb88f57bec883f1 ;;
        services/chat-service/app/services/llm_service.py) p04_blob=f2c4676d9cf90a14322b8f60eff319564bc8c1ff ;;
        services/chat-service/scripts/postgres_backfill.py) p04_blob=d8427aa861e621fac98d1018e60fd9e91415eb06 ;;
        services/chat-service/scripts/reconcile_operations.py) p04_blob=19d0ba4fe4cb993e5f7b6fac6df725bc91cfb620 ;;
        services/chat-service/scripts/run_evaluation.py) p04_blob=d24bcce6ed20f5fe5d735f7559ea1c41115dc557 ;;
        services/chat-service/scripts/seed_evaluation_data.py) p04_blob=ad85d209a393ff31f6a4fe446b5e372e652203ee ;;
        services/chat-service/tests/conftest.py) p04_blob=c5e46db0d9d5033c3bd329ad319728785bcca102 ;;
        services/chat-service/tests/evaluation/test_dataset.py) p04_blob=d5338b4131eab979160ce7e050097f6be7718e47 ;;
        services/chat-service/tests/evaluation/test_metrics.py) p04_blob=333e1f2ff9332c9fbf628d78590725c286d540d4 ;;
        services/chat-service/tests/evaluation/test_report_cli.py) p04_blob=5f718a0659f3d532395b1241caf2c5bc388ce7fb ;;
        services/chat-service/tests/evaluation/test_runner.py) p04_blob=35a0716b39303aca26ed201050b0d9ed43a5c931 ;;
        services/chat-service/tests/integration/test_chat_authorization.py) p04_blob=6a44cc30c6bad22dde1901ac182e4688bf99efb1 ;;
        services/chat-service/tests/integration/test_chat_final_component.py) p04_blob=228c26fae05734f55a3b115ba0ba60f24cf46946 ;;
        services/chat-service/tests/integration/test_chat_idempotency.py) p04_blob=f999b49cb0391e2cf72adb4c54f727e8a33425a8 ;;
        services/chat-service/tests/integration/test_chat_usage_quota_mongo.py) p04_blob=f107559bebe46e2e16de7bc4ccc2933dcb969eb2 ;;
        services/chat-service/tests/integration/test_mongodb_principal_isolation.py) p04_blob=062ed39935e4087c0115cff166aa47138984f4dc ;;
        services/chat-service/tests/integration/test_postgres_backfill_mongo.py) p04_blob=b0d1ed06b099f83416017d04122f27a92003dadc ;;
        services/chat-service/tests/unit/test_chat_authorization_policy.py) p04_blob=1071ae7c2147942a199b7c376663fadecb793785 ;;
        services/chat-service/tests/unit/test_chat_controller_idempotency.py) p04_blob=c0d81c7cce57c0db6a780fa7c0e272fc7765babf ;;
        services/chat-service/tests/unit/test_chat_operation_repository.py) p04_blob=16ba03b78a940cc965d18640f14cf0ea7baf16ff ;;
        services/chat-service/tests/unit/test_chat_usage_quota.py) p04_blob=781400a60cbe215e5edcb6b4d95ca433cd135515 ;;
        services/chat-service/tests/unit/test_final_authority_setting.py) p04_blob=d7af92fc1f2cfb89459b08d301b8d57c29647b87 ;;
        services/chat-service/tests/unit/test_generate.py) p04_blob=639a816527fba04ecc8c1dd0779a79f513814ff2 ;;
        services/chat-service/tests/unit/test_hardening_fixes.py) p04_blob=41a090ea3c84a7324da8a5d4af7f20a696f336ef ;;
        services/chat-service/tests/unit/test_health.py) p04_blob=8c85a9d9d646c75b94acd1babb5ac26882ae1ec8 ;;
        services/chat-service/tests/unit/test_llm_adapter.py) p04_blob=89b40d176341b04ab18d47678e2764d9068cff9c ;;
        services/chat-service/tests/unit/test_observability_metrics.py) p04_blob=d217835b737b04421ca70fcb37f4a0d620af7b34 ;;
        services/chat-service/tests/unit/test_pagination.py) p04_blob=cec172fbcef98a59a67f8b4f6fef1bede9f0f09f ;;
        services/chat-service/tests/unit/test_postgres_backfill.py) p04_blob=fa369375062dd5b24f2bac07e439e20248245443 ;;
        services/chat-service/tests/unit/test_tenant_authorization_client.py) p04_blob=76fa5500cb27c0fcfec8a68ed5877af6037f2170 ;;
        services/retrieval-service/README.md) p04_blob=89e69e20231b5da2e9aa464a2e0f2fe77196ff8f ;;
      esac
      if [[ "$(git ls-files --stage -- "$file" 2>/dev/null)" != "100644 $p04_blob 0"$'\t'"$file" ]] ||
         ! git diff --quiet -- "$file"; then
        echo "Unreviewed Person 04 chat content: $file"; exit 1
      fi ;;
    # SEC01 files require exact reviewed regular-file blobs in the index and working tree.
    apps/web/package.json|apps/web/package-lock.json|services/tenant-service/package.json|services/tenant-service/services/tenant.service.ts|services/tenant-service/test/public-tenant-course.integration.test.ts)
      case "$file" in
        apps/web/package.json) sec01_blob=7ce1f4038524f6ac8cb81c1eb596dfd0ed40b5fc ;;
        apps/web/package-lock.json) sec01_blob=041df68de6c76e41199c4b7c663d3bf7525eeb91 ;;
        services/tenant-service/package.json) sec01_blob=48ef2fb29554d5d62dc64fe09c9ed3bfd33250f8 ;;
        services/tenant-service/services/tenant.service.ts) sec01_blob=0aab093b2e00c05c21a8ae22a929556adc170394 ;;
        services/tenant-service/test/public-tenant-course.integration.test.ts) sec01_blob=80725a2b677d4d8b5016d28954de9af33610066c ;;
      esac
      if [[ "$(git ls-files --stage -- "$file" 2>/dev/null)" != "100644 $sec01_blob 0"$'\t'"$file" ]] ||
         ! git diff --quiet -- "$file"; then
        echo "Unreviewed SEC01 content: $file"; exit 1
      fi ;;
    # PR-FE-5 frontend notifications inbox files require exact reviewed regular-file blobs in the index and working tree.
    apps/web/.env.example|apps/web/Dockerfile|apps/web/README.md|apps/web/e2e/notifications.fixture.spec.ts|apps/web/playwright.config.ts|apps/web/playwright.notifications.config.ts|apps/web/src/app/App.tsx|apps/web/src/app/routes.ts|apps/web/src/features/auth/pages/AccountPage.tsx|apps/web/src/features/notifications/api/notificationsApi.test.ts|apps/web/src/features/notifications/api/notificationsApi.ts|apps/web/src/features/notifications/api/notificationsApi.types.ts|apps/web/src/features/notifications/components/NotificationBell.test.tsx|apps/web/src/features/notifications/components/NotificationBell.tsx|apps/web/src/features/notifications/components/NotificationsInboxPanel.tsx|apps/web/src/features/notifications/config/notificationsConfig.ts|apps/web/src/features/notifications/model/useNotificationsInbox.ts|apps/web/src/features/notifications/pages/NotificationsPage.tsx|apps/web/src/features/workspace/pages/WorkspacePage.tsx|apps/web/src/shared/theme/styles.css|apps/web/src/shared/ui/Icon.tsx|apps/web/src/vite-env.d.ts)
      case "$file" in
        apps/web/.env.example) fe05_blob=ec06a766b965e097a558163c64d6b9a5f3f80fdb ;;
        apps/web/Dockerfile) fe05_blob=33cf31a3edecebf7c0399f9e24fca9705e97f588 ;;
        apps/web/README.md) fe05_blob=fca706b7ac9c947200759cea697d2fe0f4fe1f09 ;;
        apps/web/e2e/notifications.fixture.spec.ts) fe05_blob=6c4aaa3969c253b26115e117d6b792492ec77d6b ;;
        apps/web/playwright.config.ts) fe05_blob=507a376dd7ec3123975097c2869ecea119ee7b71 ;;
        apps/web/playwright.notifications.config.ts) fe05_blob=a4ead83ab60846ba91042e30844e186fe8c98712 ;;
        apps/web/src/app/App.tsx) fe05_blob=fc4779398e3a056d39becb6a78b4a8dc2aaf8788 ;;
        apps/web/src/app/routes.ts) fe05_blob=e72588167810a4692e9dc317f8052fe07eebadb9 ;;
        apps/web/src/features/auth/pages/AccountPage.tsx) fe05_blob=d55532845c78a5dedc14908760e374c22f017770 ;;
        apps/web/src/features/notifications/api/notificationsApi.test.ts) fe05_blob=d04d3364bc4b1f9775e4faa48075553720b7c9cc ;;
        apps/web/src/features/notifications/api/notificationsApi.ts) fe05_blob=fa42e267aca2da6debd1611537527192c2beed69 ;;
        apps/web/src/features/notifications/api/notificationsApi.types.ts) fe05_blob=0bed99e4db4ff0894ed709ec2b6bb0421ea022f1 ;;
        apps/web/src/features/notifications/components/NotificationBell.test.tsx) fe05_blob=e77f579816c5ac5b88dd184be666823b3d7d7bcb ;;
        apps/web/src/features/notifications/components/NotificationBell.tsx) fe05_blob=b3220b3a9cd201e228ed563354763b07a2ead302 ;;
        apps/web/src/features/notifications/components/NotificationsInboxPanel.tsx) fe05_blob=2dbee69f929a7fbc5afae3a6fc014f0581f75c91 ;;
        apps/web/src/features/notifications/config/notificationsConfig.ts) fe05_blob=0417968715761e7759abe67e9cf0dca873f7c700 ;;
        apps/web/src/features/notifications/model/useNotificationsInbox.ts) fe05_blob=3a2c0391c364a832514b4067d055392e9a0a43e2 ;;
        apps/web/src/features/notifications/pages/NotificationsPage.tsx) fe05_blob=59b9fbecc1e2e9ac4abb21f7779e474c5eb293c7 ;;
        apps/web/src/features/workspace/pages/WorkspacePage.tsx) fe05_blob=30a7b183c8ced629a4664812c55c7abfb42b1444 ;;
        apps/web/src/shared/theme/styles.css) fe05_blob=88861448e1aaf0390506e0696854a9b9a4d0bd84 ;;
        apps/web/src/shared/ui/Icon.tsx) fe05_blob=93edaf4a4854f5e9aba7fe1fac1a103cc688eab9 ;;
        apps/web/src/vite-env.d.ts) fe05_blob=a6b017df956d519e7a4279ba4bd0777d9e5004a6 ;;
      esac
      if [[ "$(git ls-files --stage -- "$file" 2>/dev/null)" != "100644 $fe05_blob 0"$'\t'"$file" ]] ||
         ! git diff --quiet -- "$file"; then
        echo "Unreviewed PR-FE-5 notifications inbox content: $file"; exit 1
      fi ;;
    # Reranker variant B (ADR-0002) retrieval-service files require exact reviewed regular-file blobs in the index and working tree.
    services/retrieval-service/.env.example|services/retrieval-service/app/core/config.py|services/retrieval-service/app/observability/metrics.py|services/retrieval-service/app/retrieval/reranker.py|services/retrieval-service/evaluation/README.md|services/retrieval-service/evaluation/reranking/__init__.py|services/retrieval-service/evaluation/reranking/ab.py|services/retrieval-service/evaluation/reranking/cli.py|services/retrieval-service/pyproject.toml|services/retrieval-service/tests/evaluation/test_reranking_ab.py|services/retrieval-service/tests/unit/test_reranker.py|services/retrieval-service/uv.lock)
      case "$file" in
        services/retrieval-service/.env.example) rrb_blob=ecba32d4735d8027c55139b69921589826762ea8 ;;
        services/retrieval-service/app/core/config.py) rrb_blob=a4554782a7db83d355daa331b7b17a7bdcea49d5 ;;
        services/retrieval-service/app/observability/metrics.py) rrb_blob=f00c1bd3c6359cf86aa36a916d96001a057dc933 ;;
        services/retrieval-service/app/retrieval/reranker.py) rrb_blob=c5b0d0b235285110e9486cd1e6556d2ebc005a12 ;;
        services/retrieval-service/evaluation/README.md) rrb_blob=b0ba24763fafe5538b6a3367725314975bc1cd18 ;;
        services/retrieval-service/evaluation/reranking/__init__.py) rrb_blob=f00074fb287c2505b985ed6781c98acf33640265 ;;
        services/retrieval-service/evaluation/reranking/ab.py) rrb_blob=42d7a7009b23a80242f3bcbfa7e0d4210e0a7e76 ;;
        services/retrieval-service/evaluation/reranking/cli.py) rrb_blob=548d35305b76f0b772faac2ac74fa1b7cce96298 ;;
        services/retrieval-service/pyproject.toml) rrb_blob=81d84a2d981792c59d4b42db7506f150ae942b14 ;;
        services/retrieval-service/tests/evaluation/test_reranking_ab.py) rrb_blob=14fcee19da33ebbee060199b65a149012d78a991 ;;
        services/retrieval-service/tests/unit/test_reranker.py) rrb_blob=d7ae6f655a43aa0fbb550af4432c6848e7def7e0 ;;
        services/retrieval-service/uv.lock) rrb_blob=27b755ce7db498f01ddeaf4b64f0a9ebdae6631b ;;
      esac
      if [[ "$(git ls-files --stage -- "$file" 2>/dev/null)" != "100644 $rrb_blob 0"$'\t'"$file" ]] ||
         ! git diff --quiet -- "$file"; then
        echo "Unreviewed reranker variant B content: $file"; exit 1
      fi ;;
    # Chat inference pricing (pricing-2026-12-18) files require exact reviewed regular-file blobs in the index and working tree.
    services/chat-service/app/services/pricing.py|services/chat-service/tests/unit/test_pricing.py)
      case "$file" in
        services/chat-service/app/services/pricing.py) prc_blob=21fb0008d260401ffb202e577bb3d581a75d5304 ;;
        services/chat-service/tests/unit/test_pricing.py) prc_blob=9cab6ef4a6c9c7a4d3bd8537d3f6817e4fcb1b4f ;;
      esac
      if [[ "$(git ls-files --stage -- "$file" 2>/dev/null)" != "100644 $prc_blob 0"$'\t'"$file" ]] ||
         ! git diff --quiet -- "$file"; then
        echo "Unreviewed chat pricing content: $file"; exit 1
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
    # Exact feature and CI integration paths reviewed for this PR; protected blob cases remain above.
    .github/scripts/verify-ci-candidate.mjs|.github/workflows/ci-required.yml|.github/workflows/document-r1.yml|.github/workflows/frontend.yml|contracts/examples/notifications.v1.json|contracts/openapi/notifications.v1.yaml|infrastructure/sandbox/.env.example|infrastructure/sandbox/compose.yaml|infrastructure/sandbox/runtime-credentials.mjs|infrastructure/sandbox/verify-mongo.mjs|scripts/notification-migrate.mjs|services/document-service/src/main/java/com/linh/document/controller/NotificationOutboxController.java|services/document-service/src/main/java/com/linh/document/services/business/NotificationOutbox.java|services/notification-service/.env.example|services/notification-service/README.md|services/notification-service/compose.yaml|services/notification-service/database/schema.dbml|services/notification-service/dto/request/notification.request.ts|services/notification-service/helpers/notification-http.helper.ts|services/notification-service/index.ts|services/notification-service/package.json|services/notification-service/repositories/notification.repository.ts|services/notification-service/routes/notification.route.ts|services/notification-service/services/notification.service.ts|services/tenant-service/helpers/notification-outbox.helper.ts|services/tenant-service/models/tenant-invitation.model.ts|services/tenant-service/routes/notification.route.ts|services/tenant-service/services/membership.service.ts|test/notifications-config.test.js|test/notifications.integration.ts|test/sandbox-config.test.js|test/ci-candidate.test.js) ;;
    .github/scripts/verify-ci-candidate.mjs|.github/workflows/ci-required.yml|.github/workflows/document-r1.yml|.github/workflows/frontend.yml|contracts/examples/conversation-library.v1.json|contracts/openapi/conversation-library.v1.yaml|infrastructure/sandbox/.env.example|infrastructure/sandbox/compose.yaml|infrastructure/sandbox/runtime-credentials.mjs|infrastructure/sandbox/verify-mongo.mjs|services/chat-service/app/api/controllers/conversation_library_controller.py|services/chat-service/app/schemas/conversation_library.py|services/chat-service/app/services/conversation_library.py|services/chat-service/scripts/conversation_library_migrate.py|services/chat-service/tests/contract/test_conversation_library.py|services/chat-service/tests/integration/test_conversation_library.py|test/sandbox-config.test.js|test/ci-candidate.test.js) ;;
    .github/scripts/verify-ci-candidate.mjs|.github/workflows/ci-required.yml|.github/workflows/document-r1.yml|.github/workflows/frontend.yml|contracts/examples/activity-audit.v1.json|contracts/openapi/activity-audit.v1.yaml|infrastructure/sandbox/.env.example|infrastructure/sandbox/compose.yaml|infrastructure/sandbox/runtime-credentials.mjs|infrastructure/sandbox/verify-mongo.mjs|scripts/activity-audit-migrate.mjs|services/tenant-service/configs/activity.config.ts|services/tenant-service/controllers/admin/tenant.controller.ts|services/tenant-service/dto/request/activity.request.ts|services/tenant-service/helpers/tenant.helper.ts|services/tenant-service/models/tenant-audit.model.ts|services/tenant-service/routes/activity.route.ts|services/tenant-service/services/activity.service.ts|services/tenant-service/services/course.service.ts|services/tenant-service/services/membership.service.ts|services/tenant-service/test/activity.test.ts|test/sandbox-config.test.js|test/ci-candidate.test.js) ;;
    .github/scripts/verify-ci-candidate.mjs|.github/workflows/ci-required.yml|.github/workflows/document-r1.yml|.github/workflows/frontend.yml|contracts/examples/storage-quota.v1.json|contracts/openapi/storage-quota.v1.yaml|infrastructure/sandbox/.env.example|infrastructure/sandbox/compose.yaml|infrastructure/sandbox/runtime-credentials.mjs|infrastructure/sandbox/verify-mongo.mjs|scripts/storage-quota-migrate.mjs|services/document-service/src/main/java/com/linh/document/configuration/StorageQuotaCors.java|services/document-service/src/main/java/com/linh/document/controller/StorageQuotaController.java|services/document-service/src/main/java/com/linh/document/services/business/impl/UploadServiceImpl.java|services/document-service/src/test/java/com/linh/document/controller/StorageQuotaHttpTest.java|services/document-service/src/test/java/com/linh/document/services/business/impl/UploadServiceImplTest.java|services/document-service/src/test/java/com/linh/document/services/storage/StorageQuotaMongoTest.java|services/tenant-service/routes/storage.route.ts|test/sandbox-config.test.js|test/storage-quota-migration.test.js|test/ci-candidate.test.js) ;;
  *) if ! node .github/scripts/check-approved-d03-scope.mjs "$file"; then
       echo "Outside dependency scope: $file"; exit 1
     fi ;;
  esac
done
