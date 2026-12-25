#!/usr/bin/env bash
set -euo pipefail
while IFS= read -r file; do
  # Local full-stack setup: approved exact blobs only.
  local_full_blob=
  case "$file" in
    .gitattributes) local_full_blob=939c83ea400c488deba50b07504b4b2e5a14e15a ;;
    README.md) local_full_blob=349f2011b63b3d19e16108ff2d3d7fa21f5ea0f2 ;;
    infrastructure/local-full/README.md) local_full_blob=865f0c3554a3a1e51b33d4f21411b0881d7e8b65 ;;
    infrastructure/local-full/compose.yaml) local_full_blob=8cb471b50d2a0b42b8a26387bb80350ee34304c2 ;;
    infrastructure/local-full/local-full.mjs) local_full_blob=2f830e672f38353ca5f9b5d0e827415524e30b16 ;;
    infrastructure/local-full/mongo-init.js) local_full_blob=6e1b616a7253a40efd4e6be3ca4e5d7d5758f419 ;;
    test/local-full.test.js) local_full_blob=fec84ce18136347179e4e85defe93f32ec1a3801 ;;
  esac
  if [[ -n "$local_full_blob" && "$(git ls-files --stage -- "$file")" == "100644 $local_full_blob 0"$'\t'"$file" ]] && git diff --quiet -- "$file"; then
    continue
  fi
  # Reviewed web answers, phone PDFs and sign-in screens (docs/reports/2026-12-25/2026-12-25-web-answers-pdf-auth-review.md): exact regular-file snapshots only.
  web_reading_blob=
  case "$file" in
    apps/web/e2e/personal-documents.fixture.spec.ts) web_reading_blob=efa6b1267b62a0c1244c93f83110a5e327a65a37 ;;
    apps/web/package-lock.json) web_reading_blob=e1f06868f8b43f7c5af21a307c80da020b731151 ;;
    apps/web/package.json) web_reading_blob=0f6f2bd29e4104ad974604d5f9899c332c6129e3 ;;
    apps/web/src/app/App.tsx) web_reading_blob=f619bd9982342c9b986f553d02c3ae30ae1f9db5 ;;
    apps/web/src/features/auth/components/AuthEntry.tsx) web_reading_blob=25bfcd31f8d2612722eabd282c66591e153ccc09 ;;
    apps/web/src/features/auth/components/LoginForm.tsx) web_reading_blob=6edaad9c570971cb76580b97ef5d02367487e77a ;;
    apps/web/src/features/auth/components/RegistrationForm.test.tsx) web_reading_blob=04e14348390f2b11cbf051d2c260af04152e5c46 ;;
    apps/web/src/features/auth/components/RegistrationForm.tsx) web_reading_blob=f859fcb43a8dd5d5e84a513ae71413a94897f0c7 ;;
    apps/web/src/features/auth/model/passwordToken.ts) web_reading_blob=9f714fd347cff906ccfcdd7ca8b012c5aea0a2e7 ;;
    apps/web/src/features/auth/pages/LoginPage.tsx) web_reading_blob=f17343acd78b00025e3ad59d33ba374af1a983ea ;;
    apps/web/src/features/auth/pages/PasswordPages.test.tsx) web_reading_blob=e63a89c7dd89c0ea099cc51a757c403eb41f1b11 ;;
    apps/web/src/features/auth/pages/ResetPasswordPage.tsx) web_reading_blob=4bff0187643d4d2a2b849e56c35522c799b6a6b1 ;;
    apps/web/src/features/auth/pages/SignupPage.tsx) web_reading_blob=bb229d6d927438065035d5bc5252a692e0e50ed9 ;;
    apps/web/src/features/courseChat/components/AnswerMarkdown.test.tsx) web_reading_blob=83268c2b40e0e87f84b03e7c7a5b8b7a2998f530 ;;
    apps/web/src/features/courseChat/components/AnswerMarkdown.tsx) web_reading_blob=165416a5fc2a20553070db45327b7197f751e45d ;;
    apps/web/src/features/courseChat/components/ChatMessages.tsx) web_reading_blob=e9c365509e270ea0716ef49e438443198fec18aa ;;
    apps/web/src/features/courseChat/components/courseChat.css) web_reading_blob=03e9934289bb18d808ff645ab481ec4595eeb664 ;;
    apps/web/src/features/courseChat/model/answerMath.test.ts) web_reading_blob=69012ceed9e2735f98b64c769e4386c74917e890 ;;
    apps/web/src/features/courseChat/model/answerMath.ts) web_reading_blob=df0055c98bf24080b2ea2d63ec02748805a47522 ;;
    apps/web/src/features/documents/components/CourseOriginal.test.tsx) web_reading_blob=a6407035d95cf03b30fb3282ae15d44a5310c4af ;;
    apps/web/src/features/documents/components/CourseOriginal.tsx) web_reading_blob=d1977490da0b1b89188ea5407991ec4c52d05533 ;;
    apps/web/src/features/personalDocuments/components/PersonalDetails.tsx) web_reading_blob=8e51bd0c5bfe1a5fa9f6f6cc8ce4d7c06b5bd770 ;;
    apps/web/src/features/personalDocuments/model/library.ts) web_reading_blob=d0c8b7e4dab1ef97ce781039a5557e1372dffd2a ;;
    apps/web/src/features/personalDocuments/pages/PersonalDocumentsPage.test.tsx) web_reading_blob=775ac985f182530b4b095debff06602aa34bf28e ;;
    apps/web/src/features/personalDocuments/pages/PersonalDocumentsPage.tsx) web_reading_blob=e0765fce2c2722f9c539bafd9eb98df7339cd35a ;;
    apps/web/src/features/personalDocuments/pages/personalDocuments.css) web_reading_blob=7b2cfea16a1cb46670ddf051bd6a1df929bc8f5f ;;
    apps/web/src/main.tsx) web_reading_blob=ce64af8164ef2932f1ed9761007238d5211d615c ;;
    apps/web/src/shared/theme/styles.css) web_reading_blob=7c2aa2f5e935c60a6df4493003974da81e09f7dc ;;
    apps/web/src/shared/ui/PdfPages.tsx) web_reading_blob=10ee06258da721d58ac3e6990672cdb721f4810e ;;
    apps/web/src/shared/ui/PdfPreview.test.tsx) web_reading_blob=989bb6a9ed754422eec6eab14fb83ce129165031 ;;
    apps/web/src/shared/ui/PdfPreview.tsx) web_reading_blob=70573201f03243dcf49ed59d438da39556f124d0 ;;
    apps/web/src/test/inlinePdf.ts) web_reading_blob=ba64a4b9e2b75c07514f618bb1a2309e0eb7436c ;;
    apps/web/vite.config.ts) web_reading_blob=60a1d40df34af0e49ebb1e374c70042dd9e47008 ;;
  esac
  if [[ -n "$web_reading_blob" ]] &&
     [[ "$(git ls-files --stage -- "$file" 2>/dev/null)" == "100644 $web_reading_blob 0"$'\t'"$file" ]] &&
     git diff --quiet -- "$file"; then
    continue
  fi
  # Reviewed web clean address and tab icon (docs/reports/2026-12-23/2026-12-23-web-clean-url-review.md): exact regular-file snapshots only.
  clean_url_blob=
  case "$file" in
    apps/web/index.html) clean_url_blob=237389133fc52a80366d597e9fc78cac0d025f55 ;;
    apps/web/public/favicon.svg) clean_url_blob=74e92317f05fdba1637e7e15e5ed644085609580 ;;
    apps/web/src/features/auth/model/AuthSessionProvider.tsx) clean_url_blob=4b6ce4ba28f303e39613d43138d8789f0f1a928a ;;
    apps/web/src/features/auth/pages/AccountPage.tsx) clean_url_blob=239b8b201898d0417ca033521ed17917c8c71032 ;;
    apps/web/src/features/auth/pages/AuthPages.test.tsx) clean_url_blob=204d92e4f9a59d1577ad615927b2d46c622024ef ;;
    apps/web/src/features/documents/components/DocumentsHub.test.tsx) clean_url_blob=dd0cd733fe5dfedab639eac843cc2b7420a350fb ;;
    apps/web/src/features/documents/components/DocumentsHub.tsx) clean_url_blob=92c26564335308da8f2737a3e6af853fe5122f5e ;;
    apps/web/src/features/documents/pages/LiveDocumentsPage.tsx) clean_url_blob=b9f575f2c31364f9a46e6d576595960f9e416c69 ;;
    apps/web/src/features/evaluation/pages/LiveEvaluationPage.tsx) clean_url_blob=cfa51f1f79501cdd40d82c5cf2759ae8303aab60 ;;
    apps/web/src/features/notifications/components/NotificationBell.tsx) clean_url_blob=5ca104b800556d75fd91bb7753c8432bb39c7d2c ;;
    apps/web/src/features/notifications/pages/NotificationsPage.tsx) clean_url_blob=7bd80c881587ac2b543e5fe1ddfee4d85bad8f6c ;;
    apps/web/src/features/personalDocuments/pages/PersonalDocumentsPage.tsx) clean_url_blob=34a3061e3a27baad37a2d193a106ce8bbe63212b ;;
    apps/web/src/features/workspace/model/tenantScope.test.tsx) clean_url_blob=104648d86a9f8071c59c73643cdc67b2a018d030 ;;
    apps/web/src/features/workspace/model/tenantScope.ts) clean_url_blob=fd018f456bca60714b266c2feb89a5e5b8d9b049 ;;
    apps/web/src/features/workspace/pages/WorkspacePage.test.tsx) clean_url_blob=9533006ae149f3f9895604245ca59f795e789d62 ;;
    apps/web/src/features/workspace/pages/WorkspacePage.tsx) clean_url_blob=1e19f011014439f62439206a4adb1761d212ef57 ;;
    apps/web/src/shared/layout/LiveShell.tsx) clean_url_blob=f86d87235adf163dc3980dec35dced969ddcc2f7 ;;
    apps/web/src/test/setup.ts) clean_url_blob=bf11e8019cff33b751199a39b37093e5433327fd ;;
  esac
  if [[ -n "$clean_url_blob" ]] &&
     [[ "$(git ls-files --stage -- "$file" 2>/dev/null)" == "100644 $clean_url_blob 0"$'\t'"$file" ]] &&
     git diff --quiet -- "$file"; then
    continue
  fi
  # Reviewed web password forgot/reset and overview cleanup (docs/reports/2026-12-23/2026-12-23-web-password-reset-review.md): exact regular-file snapshots only.
  password_reset_blob=
  case "$file" in
    apps/web/src/app/App.tsx) password_reset_blob=6b567573c5a7f357009f80332cd730b75b7d41cd ;;
    apps/web/src/features/admin/pages/LiveOverviewPage.tsx) password_reset_blob=334be42a868e12c17482ea8b534c65471f216754 ;;
    apps/web/src/features/auth/api/authApi.ts) password_reset_blob=de0d86f9fa79a6f68f2c3c651c18802ed0e6904a ;;
    apps/web/src/features/auth/model/passwordFailure.ts) password_reset_blob=f32d44acec6a4a7995ed8a2dcd55692ef7f1b75b ;;
    apps/web/src/features/auth/model/passwordToken.ts) password_reset_blob=01cf78186df609f5a6ca822df529844cc1a4e412 ;;
    apps/web/src/features/auth/pages/ForgotPasswordPage.tsx) password_reset_blob=736fbd685bfeba396761ed22d09ade0aee7b937d ;;
    apps/web/src/features/auth/pages/LoginPage.tsx) password_reset_blob=96a68ebaaedffe13f58cb3e1b839bfa43c23cee8 ;;
    apps/web/src/features/auth/pages/PasswordPages.test.tsx) password_reset_blob=33ef0fe9c6556af8f4827a7d5bc465d4da30b427 ;;
    apps/web/src/features/auth/pages/ResetPasswordPage.tsx) password_reset_blob=13ca978526f4e277a8c80e35f036f15801e3c94a ;;
    apps/web/src/features/workspace/pages/WorkspacePage.tsx) password_reset_blob=55f9b909d19c5ba43dd6e85cccc8bade50ad0bfa ;;
    apps/web/src/shared/theme/styles.css) password_reset_blob=8d87c634c655a9d8ac9bc66994abf26fdcced672 ;;
  esac
  if [[ -n "$password_reset_blob" ]] &&
     [[ "$(git ls-files --stage -- "$file" 2>/dev/null)" == "100644 $password_reset_blob 0"$'\t'"$file" ]] &&
     git diff --quiet -- "$file"; then
    continue
  fi
  # Reviewed web platform management (docs/reports/2026-12-23/2026-12-23-web-platform-admin-review.md): exact regular-file snapshots only.
  web_platform_blob=
  case "$file" in
    apps/web/src/features/auth/pages/AccountPage.tsx) web_platform_blob=d509a9e75b167ae36d49d2388040965a5a1cd6fa ;;
    apps/web/src/features/evaluation/pages/LiveEvaluationPage.tsx) web_platform_blob=9e7eb92fcf7e43e7424165e6a27b0925ba8bdf86 ;;
    apps/web/src/features/management/__tests__/management.test.tsx) web_platform_blob=680345086b420deb095246aaf10ebbe83ccca733 ;;
    apps/web/src/features/management/api/managementApi.ts) web_platform_blob=628de1e4360477153b02b689a43055c438ea79a7 ;;
    apps/web/src/features/management/management.css) web_platform_blob=b23b46322885fc2fb3fd6e9f10030a080da1bba5 ;;
    apps/web/src/features/management/model/drafts.ts) web_platform_blob=c3d6dfbf14e127eca867656de688d7c44ce718ab ;;
    apps/web/src/features/management/model/labels.ts) web_platform_blob=3baf37fb30fafdd92caa59e6220d79de9b7ee74f ;;
    apps/web/src/features/management/model/useAction.ts) web_platform_blob=de878809a4aefee3c679e4a5ba6c0b682f1271e9 ;;
    apps/web/src/features/management/pages/CoursesPage.tsx) web_platform_blob=edc6207d33ff8c61b739efd8317b5bd1f93b54c2 ;;
    apps/web/src/features/management/pages/OrganizationPage.tsx) web_platform_blob=0bed034a6fb05123defb9ea014e91f3e4a1c0824 ;;
    apps/web/src/features/management/pages/PlatformPage.tsx) web_platform_blob=2ae5f76cdf4aad15b8783f27bc6186ecf8b4c138 ;;
    apps/web/src/features/notifications/pages/NotificationsPage.tsx) web_platform_blob=b7af3f49e6a95dda1b63e64feade4fe04e1c5413 ;;
    apps/web/src/features/workspace/config/workspaceConfig.ts) web_platform_blob=ae244b959eef1bc36f9bdb146ca96baed24ff528 ;;
    apps/web/src/features/workspace/pages/WorkspacePage.tsx) web_platform_blob=563e8f932564b0ea2ce5ad2e3dcebf1c8d70f428 ;;
    apps/web/src/shared/layout/LiveShell.tsx) web_platform_blob=a4cb398f4de69ce4eb654b4c44e95f991e9cacba ;;
  esac
  if [[ -n "$web_platform_blob" ]] &&
     [[ "$(git ls-files --stage -- "$file" 2>/dev/null)" == "100644 $web_platform_blob 0"$'\t'"$file" ]] &&
     git diff --quiet -- "$file"; then
    continue
  fi
  # Reviewed tenant onboarding (owner by email, owner invitation reissue): exact regular-file snapshots only.
  tenant_onboarding_blob=
  case "$file" in
    services/tenant-service/services/tenant.service.ts) tenant_onboarding_blob=1fdddc8ce93a8d726910439f0732fde9b18a955b ;;
    services/tenant-service/routes/admin/tenant.route.ts) tenant_onboarding_blob=b39627d145fe66ccf13ee99811454a0abf2bcdac ;;
  esac
  if [[ -n "$tenant_onboarding_blob" ]] &&
     [[ "$(git ls-files --stage -- "$file" 2>/dev/null)" == "100644 $tenant_onboarding_blob 0"$'\t'"$file" ]] &&
     git diff --quiet -- "$file"; then
    continue
  fi
  # Reviewed member names (docs/reports/2026-12-23/2026-12-23-tenant-member-names-review.md): exact regular-file snapshots only.
  member_names_blob=
  case "$file" in
    apps/web/src/features/management/__tests__/management.test.tsx) member_names_blob=58abbb85acf11584fb693ef87a32e1f710b82739 ;;
    apps/web/src/features/management/api/managementApi.ts) member_names_blob=09222a3f9de07f1d51cc9e849ab0c5111912cd75 ;;
    apps/web/src/features/management/management.css) member_names_blob=2742a80d70eca2a497e157d23a66d5f451e8948a ;;
    apps/web/src/features/management/model/labels.ts) member_names_blob=09f7f55acefa402f57ef8c9f5ccba4b7238105a2 ;;
    apps/web/src/features/management/pages/CoursesPage.tsx) member_names_blob=48f1a5d433c71d23d1ee1059e0362f3859a9fba6 ;;
    apps/web/src/features/management/pages/MembersPage.tsx) member_names_blob=5ea2242fcf61b7edd8bc07e7266607786525ffa1 ;;
    apps/web/src/features/management/pages/OrganizationPage.tsx) member_names_blob=be1f40ad5821f5a2f17e224680edfaf16504cf44 ;;
    contracts/openapi/tenant-management.v1.yaml) member_names_blob=cf638f4a2f9a21d6b66af3e33702d74cc2eab4bf ;;
    services/tenant-service/controllers/admin/course.controller.ts) member_names_blob=9544312c0c7d9dc734e581411b14e2fdb036cb2e ;;
    services/tenant-service/controllers/admin/tenantMembership.controller.ts) member_names_blob=e011b28692f0c0e0d499a9f60745cd407d33f3b6 ;;
  esac
  if [[ -n "$member_names_blob" ]] &&
     [[ "$(git ls-files --stage -- "$file" 2>/dev/null)" == "100644 $member_names_blob 0"$'\t'"$file" ]] &&
     git diff --quiet -- "$file"; then
    continue
  fi
  # Reviewed web live workspace (PR #98, docs/reports/2026-12-23/2026-12-23-web-live-workspace-review.md): exact regular-file snapshots only.
  web_live_blob=
  case "$file" in
    apps/web/.env.example) web_live_blob=011628edb33034dda1b4ad10fd417b9dcd344b2c ;;
    apps/web/Dockerfile) web_live_blob=90b0136efa14b31466e93e4739185d11532713e0 ;;
    apps/web/nginx/default.conf.template) web_live_blob=dec43e9dd33252d1510fd38ad3f5a328682c19a8 ;;
    apps/web/src/app/App.tsx) web_live_blob=3b8e1de559a537780ab7490ab2b9c949a5c2772a ;;
    apps/web/src/features/activityAudit/components/ActivityFilters.tsx) web_live_blob=aeb6fa006981b254b5877265afd47472fa3850fc ;;
    apps/web/src/features/activityAudit/model/filters.ts) web_live_blob=c612e640c0c76444153c613f8728beaf695b89d6 ;;
    apps/web/src/features/activityAudit/pages/activityAudit.css) web_live_blob=72b3bb2fa08da14e5eed241a487603a3d0f75bbd ;;
    apps/web/src/features/admin/components/OverviewCharts.test.tsx) web_live_blob=8129ba4488801bca071a731bbf6c51b4392cfee1 ;;
    apps/web/src/features/admin/components/OverviewCharts.tsx) web_live_blob=28ae5bc252aa75a3f8d6619ff17a7bb58a6a9c67 ;;
    apps/web/src/features/admin/pages/LiveOverviewPage.tsx) web_live_blob=e62d63926f02d49ef1d982520566f6b64535b348 ;;
    apps/web/src/features/aiUsage/api/aiUsageApi.test.ts) web_live_blob=2d184a1eaf147c77250731fa2c98102ca34f1516 ;;
    apps/web/src/features/aiUsage/api/aiUsageApi.ts) web_live_blob=86c0adbfc04ab9cbc01d741790d8ac9875ca32c0 ;;
    apps/web/src/features/aiUsage/api/aiUsageApi.types.ts) web_live_blob=02e2422ee0b1f3f3c1235de6b00aff46eae91703 ;;
    apps/web/src/features/aiUsage/components/AiUsageFilters.tsx) web_live_blob=45f179d1df39284cea8cdfd416ca6cbe729cd13d ;;
    apps/web/src/features/aiUsage/components/QuotaCards.tsx) web_live_blob=7608350bb81bb52e5e0c570e1c7153c1fc6d7ab4 ;;
    apps/web/src/features/aiUsage/pages/aiUsage.css) web_live_blob=c076dc0748273b4fbf92fc8e467326b2dded7538 ;;
    apps/web/src/features/auth/model/AuthSessionProvider.tsx) web_live_blob=d2e1b6cf3f2a63208535d05f50e3586847c5d28c ;;
    apps/web/src/features/auth/model/signedInPath.ts) web_live_blob=0fc9490e83278faee019228ab842a8847e3514c3 ;;
    apps/web/src/features/auth/pages/AccountPage.tsx) web_live_blob=9d95cb9b3ef9063a796b79babc46726ab85e8e39 ;;
    apps/web/src/features/courseChat/api/courseChatApi.test.ts) web_live_blob=591f8aa5e4a1f2b85c1bb5c7fe36c5138effa42c ;;
    apps/web/src/features/courseChat/api/courseChatApi.ts) web_live_blob=22a5012f8dc3f240547cdd833ccc423e0197c204 ;;
    apps/web/src/features/courseChat/api/courseChatApi.types.ts) web_live_blob=cd36d426020dcffb12861de92907441006549e3a ;;
    apps/web/src/features/courseChat/components/ChatMessages.tsx) web_live_blob=5ad37cbfdd449b1d9a86bfdd2eaeda08e2d3f1be ;;
    apps/web/src/features/courseChat/components/CourseSources.test.tsx) web_live_blob=3d2ee8cc5af97b3df66169878758eab0995205d4 ;;
    apps/web/src/features/courseChat/components/CourseSources.tsx) web_live_blob=d638b47bf3e6eb136b4c0d7c664500644697dc34 ;;
    apps/web/src/features/courseChat/components/DeleteConversationDialog.tsx) web_live_blob=0d164cc7b9542279092e0c6567ccc32efa06c952 ;;
    apps/web/src/features/courseChat/components/FeedbackBar.tsx) web_live_blob=76f25267feb8f544a93f972d01d8fbbbc681b5d3 ;;
    apps/web/src/features/courseChat/components/courseChat.css) web_live_blob=d0fc88d5383555eab91ccbfc05838775eb779002 ;;
    apps/web/src/features/courseChat/model/chatErrors.test.ts) web_live_blob=695b6aa3c248ac34f8e3d87ce0267b1e59f6b988 ;;
    apps/web/src/features/courseChat/model/chatErrors.ts) web_live_blob=73b6d6cf0d0bca129dddb2e1afcb2c05adc8f4ec ;;
    apps/web/src/features/courseChat/model/chatStore.ts) web_live_blob=2aef7374afff0d323737ce8646e02c88de428f28 ;;
    apps/web/src/features/courseChat/model/uuid.ts) web_live_blob=4b272c690ce783cc295671a029c218a18899b68b ;;
    apps/web/src/features/courseChat/pages/CourseChatPage.test.tsx) web_live_blob=4da6582695684e54cdb7d35bf8f83387b44ee9be ;;
    apps/web/src/features/courseChat/pages/CourseChatPage.tsx) web_live_blob=0b18411a6146b2f0328c3b6d54c1e0e6a8b4c0ab ;;
    apps/web/src/features/documents/api/courseContentApi.ts) web_live_blob=b47809418c3f38abcc97547ce4b7140f5c36f3a1 ;;
    apps/web/src/features/documents/api/courseDeletionApi.test.ts) web_live_blob=3f488f3656640cf3465708847211500f87cb3075 ;;
    apps/web/src/features/documents/api/courseDeletionApi.ts) web_live_blob=9dd795098e44aa8713f01fc32b6cf203327fc969 ;;
    apps/web/src/features/documents/components/CourseOriginal.test.tsx) web_live_blob=84935fa4fb203aed38249ea93d0712591c08da2a ;;
    apps/web/src/features/documents/components/CourseOriginal.tsx) web_live_blob=9c938c3e2481d82c08ed9585466dc2b447765379 ;;
    apps/web/src/features/documents/components/CourseUploadPanel.tsx) web_live_blob=3d166209345b327b6fe780e02e47298aca9eec3f ;;
    apps/web/src/features/documents/components/DeleteDocumentSection.test.tsx) web_live_blob=c2171f17d992abd4b0b4879835010c9d1637414e ;;
    apps/web/src/features/documents/components/DeleteDocumentSection.tsx) web_live_blob=72e40bc11dd3525fdb15e1a4b35915dcf6bd6f9a ;;
    apps/web/src/features/documents/components/DocumentDetails.tsx) web_live_blob=a94d23b2e741bfeb9f7980f8f20c4f1494c24ee2 ;;
    apps/web/src/features/documents/components/DocumentsHub.test.tsx) web_live_blob=8490c4127c6cc9d78ff1fbfb88ecaab4b0cd9767 ;;
    apps/web/src/features/documents/components/DocumentsHub.tsx) web_live_blob=5a76144f36a517474e604184f2a444849ba20453 ;;
    apps/web/src/features/documents/pages/LiveDocumentsPage.tsx) web_live_blob=2aa6cea3d63daa048560670517e9b64ceeadc2d9 ;;
    apps/web/src/features/evaluation/components/EvaluationSetModal.tsx) web_live_blob=74efbcd314d372a25f68c821f765f6aa7b2b7abf ;;
    apps/web/src/features/evaluation/pages/LiveEvaluationPage.tsx) web_live_blob=ba9161b5c687a6acbb3bc147ffd1491b240829c4 ;;
    apps/web/src/features/management/__tests__/management.test.tsx) web_live_blob=5047e0dcdd7b9305c6eebc31b88ccea634395504 ;;
    apps/web/src/features/management/api/managementApi.ts) web_live_blob=3dccedd83ef5443a1b21cac5ac22e3960942a52f ;;
    apps/web/src/features/management/components/common.tsx) web_live_blob=fc273b65cd805e52607ea62280286637e05c8ce9 ;;
    apps/web/src/features/management/management.css) web_live_blob=f534d1887f2ae44d07c5af86dd8ef3a555339ce2 ;;
    apps/web/src/features/management/model/drafts.ts) web_live_blob=7055507283fa2bd3994b8773b2ae5a5aca0c1cbb ;;
    apps/web/src/features/management/model/invitationToken.ts) web_live_blob=5e752763fadaa0db64db69eb1d077e50d47ef36e ;;
    apps/web/src/features/management/model/labels.ts) web_live_blob=c674d0ebfdc761b575d2b8c13b513f2a2b92dd2c ;;
    apps/web/src/features/management/model/useAction.ts) web_live_blob=ff2d249ab5bd8095909f6e471076c5544b7fe49f ;;
    apps/web/src/features/management/pages/AcceptInvitationPage.tsx) web_live_blob=03533e022978f60627ae7572a25000a01be327ad ;;
    apps/web/src/features/management/pages/CoursesPage.tsx) web_live_blob=948fcdc390ff450be7c19145629f4ae2966e1a39 ;;
    apps/web/src/features/management/pages/MembersPage.tsx) web_live_blob=c31f66251244372b30f64f8035cfe227855c4692 ;;
    apps/web/src/features/management/pages/OrganizationPage.tsx) web_live_blob=f84b00a3782d88ffc30ebca69348590b32da3340 ;;
    apps/web/src/features/notifications/components/NotificationsInboxPanel.tsx) web_live_blob=bd0140700e0129ddadff1913a0dc2d143de764be ;;
    apps/web/src/features/personalDocuments/components/CourseLabel.tsx) web_live_blob=cfa49db1e41e5349e09a1fa682527651fec710ea ;;
    apps/web/src/features/personalDocuments/components/UploadForm.tsx) web_live_blob=93e21bde6220cf84407cd8d71c39c024dc264ff7 ;;
    apps/web/src/features/personalDocuments/pages/PersonalDocumentsPage.test.tsx) web_live_blob=5c8f57ba62a518e94cc750544f450caf4aa50114 ;;
    apps/web/src/features/personalDocuments/pages/PersonalDocumentsPage.tsx) web_live_blob=946f5f1a1ac7739b33fcc0ceafea48de896c4026 ;;
    apps/web/src/features/personalDocuments/pages/personalDocuments.css) web_live_blob=b0c579a729dd36d9311972c217723c6e137b0209 ;;
    apps/web/src/features/workspace/api/workspaceApi.test.ts) web_live_blob=4757a10c852861abcfd23ac8676a34ef44193647 ;;
    apps/web/src/features/workspace/api/workspaceApi.ts) web_live_blob=832583d43923a219156bffe1db010ff6eb260bf9 ;;
    apps/web/src/features/workspace/config/workspaceConfig.ts) web_live_blob=7350e10ba5148f124e5f8a77390a342650ea8051 ;;
    apps/web/src/features/workspace/pages/WorkspacePage.tsx) web_live_blob=2eb1134e271687fe3985e252f272a22f6eca26d3 ;;
    apps/web/src/shared/layout/LiveShell.tsx) web_live_blob=b5e09473670da652648ba559bfc38491b7dd6853 ;;
    apps/web/src/shared/theme/styles.css) web_live_blob=10ef3d99a583de11b03efb3ba71ad640d6fd6510 ;;
    apps/web/src/shared/ui/DateField.test.tsx) web_live_blob=402436537477d32814ad956325618ec34df0595c ;;
    apps/web/src/shared/ui/DateField.tsx) web_live_blob=78b00585bbd45ae32664ba5394304df7f4f8d8c5 ;;
    apps/web/src/shared/ui/Primitives.tsx) web_live_blob=bae27e982fa99ea49db4cd7638b9d23838dded92 ;;
    apps/web/src/test/courseChatFixtures.ts) web_live_blob=2a381b1158140d5b8875673de951d3d51dcabb36 ;;
    apps/web/src/vite-env.d.ts) web_live_blob=6f72ace7ece017a3e96f62cd7a5c5dfd23ad7fd5 ;;
    apps/web/test/gateway-deployment.test.mjs) web_live_blob=12effe2bf43d65fea49a3fe02c4fe0c6c3658069 ;;
  esac
  if [[ -n "$web_live_blob" ]] &&
     [[ "$(git ls-files --stage -- "$file" 2>/dev/null)" == "100644 $web_live_blob 0"$'\t'"$file" ]] &&
     git diff --quiet -- "$file"; then
    continue
  fi
  # Reviewed Tenant management contract for the Kong-published admin routes: exact snapshot only.
  tenant_management_blob=
  case "$file" in
    contracts/openapi/tenant-management.v1.yaml) tenant_management_blob=bd7be17536e0990d34ce76bd53ab626bfdbb3bdf ;;
  esac
  if [[ -n "$tenant_management_blob" ]] &&
     [[ "$(git ls-files --stage -- "$file" 2>/dev/null)" == "100644 $tenant_management_blob 0"$'\t'"$file" ]] &&
     git diff --quiet -- "$file"; then
    continue
  fi
  # Reviewed Chat history own-feedback (my_feedback): exact regular-file snapshots only.
  chat_my_feedback_blob=
  case "$file" in
    services/chat-service/app/domain/repositories/feedback_repository.py) chat_my_feedback_blob=43f04227e07820dd08989ee6ccc3fc6afbb87806 ;;
    services/chat-service/app/schemas/conversation/response.py) chat_my_feedback_blob=4e76992d290e02a113d911ac89c8eeff53168361 ;;
    services/chat-service/app/services/conversation_service.py) chat_my_feedback_blob=a63f2296795e005413cd8325dc0ec0265372f880 ;;
  esac
  if [[ -n "$chat_my_feedback_blob" ]] &&
     [[ "$(git ls-files --stage -- "$file" 2>/dev/null)" == "100644 $chat_my_feedback_blob 0"$'\t'"$file" ]] &&
     git diff --quiet -- "$file"; then
    continue
  fi
  # Reviewed course document detail excerpt fallback: exact regular-file snapshot only.
  detail_excerpt_blob=
  case "$file" in
    services/document-service/src/main/java/com/linh/document/services/business/DocumentOperationsService.java) detail_excerpt_blob=436df37cfa6e120fb1cc9143d18a961736139c68 ;;
  esac
  if [[ -n "$detail_excerpt_blob" ]] &&
     [[ "$(git ls-files --stage -- "$file" 2>/dev/null)" == "100644 $detail_excerpt_blob 0"$'\t'"$file" ]] &&
     git diff --quiet -- "$file"; then
    continue
  fi
  # Reviewed deletion-progress GET fix: exact regular-file snapshots only.
  deletion_progress_blob=
  case "$file" in
    services/document-service/src/main/java/com/linh/document/controller/CourseDocumentDeletionController.java) deletion_progress_blob=0cb8a73b91a35c3b715b5663807d9f4aab726515 ;;
    services/document-service/src/test/java/com/linh/document/controller/CourseDeletionHttpTest.java) deletion_progress_blob=9765ca8079941a9dbe0d56fc71d21c86a270007c ;;
    services/document-service/src/main/java/com/linh/document/services/authorization/DocumentVersionAuthorization.java) deletion_progress_blob=b4646e3012635511aa9e2e31f18088a14be753f3 ;;
  esac
  if [[ -n "$deletion_progress_blob" ]] &&
     [[ "$(git ls-files --stage -- "$file" 2>/dev/null)" == "100644 $deletion_progress_blob 0"$'\t'"$file" ]] &&
     git diff --quiet -- "$file"; then
    continue
  fi
  # Reviewed final-source verification snapshots; retain existing approved baselines below.
  final_source_blob=
  case "$file" in
    contracts/examples/document-source-verification.v1.json) final_source_blob=2d60ad970380ee62f6eaeb60c71cafe28463f1fb ;;
    contracts/openapi/document-source-verification.v1.yaml) final_source_blob=dbf2a31e471adb91e73e3aed21e329b7a33224c6 ;;
    services/chat-service/.env.example) final_source_blob=168fc19fd7b35f703d8513550ead6cab3478df74 ;;
    services/chat-service/README.md) final_source_blob=14454343c607b7b5d63d84666d938876446d97f2 ;;
    services/chat-service/app/ai/pipeline.py) final_source_blob=bcc463d1a01ba5384909246740196ecd48d6ad42 ;;
    services/chat-service/app/core/config.py) final_source_blob=6d1869108c8a0cff3e914c02d979ca1d605ba828 ;;
    services/chat-service/app/integrations/auth_actor_delegation/lifecycle.py) final_source_blob=41113fea21bc32a7c1031344db6d0126dd3260d0 ;;
    services/chat-service/app/integrations/document_final_authority.py) final_source_blob=97012143492bceef869cb81ecc31d659b143d502 ;;
    services/chat-service/app/integrations/final_authority.py) final_source_blob=ecceca120818bcf586e8b959b654c3c1812f88a3 ;;
    services/chat-service/app/main.py) final_source_blob=acca6a20d8885a9ac2c9c0da4fee146fa3509652 ;;
    services/chat-service/tests/unit/test_document_final_authority.py) final_source_blob=5903f9a26991a263b7b465b75e5bd81651c27fdc ;;
    services/document-service/.env.example) final_source_blob=f64a3189d23d0f5177ca179559892a9410e95400 ;;
    services/document-service/README.md) final_source_blob=227ce2669a9025a62201f12704f69bcc1a5bc31f ;;
    services/document-service/src/main/java/com/linh/document/controller/SourceVerificationController.java) final_source_blob=954cfdb1ccca24c8d855c2682879dbd216d902cf ;;
    services/document-service/src/main/java/com/linh/document/services/extraction/impl/CurrentSourceVerifier.java) final_source_blob=a80b6ed2b6c1c0fd344506a84104484e91f4a880 ;;
    services/document-service/src/test/java/com/linh/document/controller/SourceVerificationControllerTest.java) final_source_blob=ec3378852693e71405f3b72eac087dfbcf983beb ;;
    services/document-service/src/test/java/com/linh/document/services/extraction/impl/CurrentSourceVerifierIntegrationTest.java) final_source_blob=691163ef93f22ae68dcfe779e716a0bd4aca5928 ;;
  esac
  if [[ -n "$final_source_blob" ]] &&
     [[ "$(git ls-files --stage -- "$file" 2>/dev/null)" == "100644 $final_source_blob 0"$'\t'"$file" ]] &&
     git diff --quiet -- "$file"; then
    continue
  fi
  # Tenant/Chat integration: exact reviewed regular-file snapshots only.
  quota_chat_blobs=
  case "$file" in
    .github/workflows/chat-service.yml) quota_chat_blobs="4202fc661c779f71a2da6806d6d113d383e013bd e213c82b1121296d1c7cea36cebbbe3caece447e" ;;
    contracts/openapi/tenant-chat-quota.v1.yaml) quota_chat_blobs="bef783f383716309481000d028fc0ee9a940b69c 2110ad4db4e0a68a47d409c04af1a1bfb8e5fbd2 e5db0c1ec0ae1484eb8f52347a84c0b7b5dffe26" ;;
    services/chat-service/.env.example) quota_chat_blobs="9ce96f050561ba67b283fb09b7d883ce535f4d60 88aea722c2f912e52ac7a0d29863bda58c712447 8d68f89f136140535ba7f972c2ada0bed4a455b7 564ff5dd92e5b4af14883edeeaf15739025b0db3" ;;
    services/chat-service/app/core/config.py) quota_chat_blobs="3fa52d143ad51bf9459384505ecea3d0603b2784 1baad67f0930f7641868c8480cf4d41bb83379df 455a5305cd2dbcf236908aab8cbeef06e8d9e82e" ;;
    services/chat-service/app/integrations/tenant_authorization/client.py) quota_chat_blobs="4208cf42fb78e2c3d5aad1e95b805fc11c984b07 ec71aac80341aa97ceab5fd8676f579e0f1eb5ba" ;;
    services/chat-service/app/integrations/tenant_authorization/errors.py) quota_chat_blobs="80b1639f6b8364fdd6f6e1795d7a533e6df14fe8 7c0462825c1056da510d667791bf28fb402f8c0f" ;;
    services/chat-service/app/integrations/tenant_authorization/schemas.py) quota_chat_blobs="7347985f91f8b7500d467e9e5338559f5547d054 884a8ac0db45e9e27a16ea83e41b2effab654237" ;;
    services/chat-service/app/services/ai_usage_report.py) quota_chat_blobs="09a4b6f2cc6972c66762e9ac58248aba17772b98 ef68de2533c3b9afedc883c348643af5dccfb35d" ;;
    services/chat-service/app/services/ai_usage_scope.py) quota_chat_blobs="bae7d5c3cdc24ac933e339810cf872f6ef5d893d bfc999cbe10172ede80e3c79f86978d22806ee49" ;;
    services/chat-service/tests/integration/test_ai_usage_report.py) quota_chat_blobs="36284fd6cd910d70c62bdc64e52178061b7e4e0d 5a9bfcb84168f1dff6c800748dee604971d69b75" ;;
    services/chat-service/tests/unit/test_tenant_authorization_client.py) quota_chat_blobs="76fa5500cb27c0fcfec8a68ed5877af6037f2170 48431382f87dc7ba406ab36292d6c3d8949dc5e9" ;;
    services/chat-service/tests/unit/test_tenant_quota_consume.py) quota_chat_blobs="091d0b8d4357778a77322142d5c4c6bd6da85579 2ec146ff736d76b5695ea616fa9104c41deb6076" ;;
    services/chat-service/tests/integration/test_tenant_chat_quota_http.py) quota_chat_blobs="f966199c85aba1ae1815f4cfb1e32e2712afdf7e 9439aeb9492c058279dcd20e666e6bd74b85264d" ;;
    test/tenant-chat-quota-fixture.ts) quota_chat_blobs="9df48167c0d48d7e307491e022af5a0a3c4f1e34 7ec1fee804b0b32676d34d5f41efbe47ead2458a" ;;
    test/operations.integration.ts) quota_chat_blobs="7ec6961bd7bb57b165cce076bc0507f621c451a2 3f03e4da6bc586407a8dc6c18cd94b000f9f419f" ;;
  esac
  if [[ -n "$quota_chat_blobs" ]]; then
    quota_chat_index="$(git ls-files --stage -- "$file" 2>/dev/null)"
    quota_chat_approved=false
    for quota_chat_blob in $quota_chat_blobs; do
      if [[ "$quota_chat_index" == "100644 $quota_chat_blob 0"$'	'"$file" ]]; then
        quota_chat_approved=true
      fi
    done
    if [[ "$quota_chat_approved" != true ]] || ! git diff --quiet -- "$file"; then
      echo "Unreviewed Tenant/Chat integration content: $file"; exit 1
    fi
    continue
  fi
  # Linh integration candidate. Match only these exact regular files in the index and worktree.
  linh_blob=
  case "$file" in
    services/retrieval-service/tests/integration/test_inference.py) linh_blob=6ee118387f3ed52d6c8e4860aea7567453687d5f ;;
    services/retrieval-service/tests/evaluation/test_train_c.py) linh_blob=4df87e138d76671299bc977f4e32cf45489050ba ;;
    services/retrieval-service/evaluation/reranking/train_c.py) linh_blob=124ddd835bb56cc0058740090aedf3dc77f271f9 ;;
    services/retrieval-service/evaluation/reranking/train_c.json) linh_blob=bc14d42e0d85c5cc192818fae6ad291b9f8dd039 ;;
    services/retrieval-service/app/retrieval/tuned.py) linh_blob=b617034f228ea257604832b9bd806e5da223bd1a ;;
    services/retrieval-service/app/inference.py) linh_blob=8517e7d5440b04f3bdec46021a81a67aa7c4f8a0 ;;
    services/retrieval-service/app/core/config.py) linh_blob=ab2395e1bf9aa302171640ff0f0f42e9b3c39d3e ;;
    infrastructure/sandbox/qwen_abc.py) linh_blob=70f07d2c7375fc44c763d99b94fee36e25b4e014 ;;
    services/retrieval-service/tests/e2e/kong_chat_driver.py) linh_blob=cc361cfd2d0980abda68cb05a197b5a386577d4e ;;
    services/document-service/src/test/node/tenant-delete-authorization.mts) linh_blob=45ca5a9724cfa6e940d9083799403dc5bdb96b14 ;;
    infrastructure/sandbox/test_qwen_cpu_fixture.py) linh_blob=f350f2d36b9867ed11ac8960a30c9bb399370300 ;;
    infrastructure/sandbox/qwen_cpu_fixture.py) linh_blob=1ae93b9ff5a05bef2c0a69c6a5b5f0a2c5e835e5 ;;
    services/document-service/src/test/java/com/linh/document/services/queue/impl/AutomaticExtractionWorkerTest.java) linh_blob=5dccd391c3452906347860461ebb9f208def39d1 ;;
    services/document-service/src/main/java/com/linh/document/services/queue/impl/PendingExtractionRecovery.java) linh_blob=b3106383ef7910bb512ebe18ecede7d44cecb532 ;;
    services/document-service/src/main/java/com/linh/document/services/queue/impl/AutomaticExtractionWorker.java) linh_blob=bd8c2a4fe5e0fb61b7050e6812c322572c31b63d ;;
    services/retrieval-service/README.md) linh_blob=06a0261613b8af3927e729bb43a388845702f50c ;;
    services/document-service/README.md) linh_blob=abb24ecf92680688b114c44ec288cdabeb8740c3 ;;
    contracts/openapi/document.v1.yaml) linh_blob=ec27316d5a3793a487d32931e107660483f00f4c ;;
    services/document-service/src/test/java/com/linh/document/services/extraction/impl/CourseVectorSearchLoadIT.java) linh_blob=d025fa211d6ef1645f981126d4e2dd71041a8c1c ;;
    infrastructure/sandbox/embedding.compose.yaml) linh_blob=5d1b37c39511149f20a7fef244fdfd216f0970b6 ;;
    infrastructure/sandbox/qwen_smoke.py) linh_blob=9fb776f84437dfa633e85b81c446db39857332a9 ;;
    services/document-service/src/test/java/com/linh/document/services/extraction/impl/QwenReadyIT.java) linh_blob=44e376e53274d1a94eff72fbf56efc74995ffa8a ;;
    services/document-service/src/test/java/com/linh/document/services/extraction/impl/DocumentFlowFixture.java) linh_blob=cc5dd5c0fc7ac564e6d81798b48008cdb73d6c4a ;;
    infrastructure/sandbox/qwen_eval.py) linh_blob=0d019f44c5cb8dbdb0193b87486cb8b7f10b4855 ;;
    infrastructure/sandbox/test_qwen_eval.py) linh_blob=7d039d958594e2cc87092461ba5daa229babbd96 ;;
    infrastructure/sandbox/qwen_rerank.py) linh_blob=fc66c3d422bc10b173c5d9812864b50849810d7a ;;
    infrastructure/sandbox/test_qwen_rerank.py) linh_blob=3fe497237a77203693a0345a301469056930deab ;;
    services/document-service/src/main/java/com/linh/document/services/business/DocumentVersionCleanup.java) linh_blob=ba310b91da8cbe933d3083512ce1dffddeb769c3 ;;
    services/document-service/src/test/java/com/linh/document/services/business/DocumentVersionMongoTest.java) linh_blob=7fed9dcf4fa26c992be49e728271835afab7b70f ;;
    services/document-service/src/main/java/com/linh/document/controller/CourseDocumentDeletionController.java) linh_blob=d836665670b74bf9288191c03cefd87517319669 ;;
    services/document-service/src/main/java/com/linh/document/services/business/CourseDocumentDeletion.java) linh_blob=98025b5bf6a9d91c2f9820b1ba855d87d7d4ac2f ;;
    services/document-service/src/test/java/com/linh/document/controller/CourseDeletionHttpTest.java) linh_blob=80ea7adbc694bce70335fa7af21f047807bcd664 ;;
    services/document-service/src/test/java/com/linh/document/services/business/CourseDeletionMongoTest.java) linh_blob=e39069cebf203f103a581407fbd099e7e60830aa ;;
    services/document-service/src/main/java/com/linh/document/configuration/DocumentOperationsCors.java) linh_blob=67c540ba5b0ac4e032b5903f8622d87be5bddbf4 ;;
    services/document-service/src/main/java/com/linh/document/services/authorization/DocumentVersionAuthorization.java) linh_blob=685fe3cc3f9fae11cbf04acf9388e50220429e01 ;;
    services/document-service/src/main/java/com/linh/document/services/business/DocumentOperationsService.java) linh_blob=744253d21d5b2ab0cc9760dd208a3d1f10357563 ;;
    services/document-service/src/main/java/com/linh/document/services/business/DocumentVersionService.java) linh_blob=011a371eb44572da2b6751c06cfcd081734b366f ;;
    services/document-service/src/main/java/com/linh/document/repository/DocumentsRepository.java) linh_blob=93c738b4797dc91badd266ec843ab7422acd19f4 ;;
    services/document-service/src/main/java/com/linh/document/services/business/NotificationOutbox.java) linh_blob=fdb1ef8bbc85085cc6337481d24a123fed36d5fa ;;
    services/document-service/src/main/java/com/linh/document/services/business/impl/UploadServiceImpl.java) linh_blob=aae95167e58fdeff353993e09626692ebde3ef48 ;;
    services/document-service/src/main/java/com/linh/document/services/storage/IDocumentObjectStore.java) linh_blob=2320729e19358c3cc843cbe6732a0688b46f7aca ;;
    services/document-service/src/main/java/com/linh/document/services/storage/StorageQuotaService.java) linh_blob=f912058518e3300da39b8df13bd9225b581df7aa ;;
    services/document-service/src/main/java/com/linh/document/services/storage/impl/S3DocumentObjectStoreImpl.java) linh_blob=264a83b66a23ebe0d2b8160dcaaa537e20c66f26 ;;
    services/document-service/src/test/java/com/linh/document/services/storage/impl/S3DocumentObjectStoreImplTest.java) linh_blob=68e499bd19a596ae70aaceb072cfe0689cec597f ;;
    services/document-service/src/main/java/com/linh/document/services/business/CourseDeletionCleanup.java) linh_blob=8874189b86ce850be65521c820c646efe618e067 ;;
    services/retrieval-service/evaluation/dataset/models.py) linh_blob=8b122009672e702610af4d25c743b23de143acfa ;;
    services/retrieval-service/evaluation/dataset/validator.py) linh_blob=f7b81df5e64b3ae3b529b9037144d3e9990b489d ;;
    services/retrieval-service/evaluation/datasets/synthetic-se-v0.2/authorization_cases.jsonl) linh_blob=4f1d1227d3717bbd79d8622077ebcc9011096693 ;;
    services/retrieval-service/evaluation/datasets/synthetic-se-v0.2/corpus.jsonl) linh_blob=b68adbc07daf6027d5c8a4c30be58dc6ded082cd ;;
    services/retrieval-service/evaluation/datasets/synthetic-se-v0.2/documents.jsonl) linh_blob=8ef57c8c6e1305f68710b632dc230a5e629fbdb3 ;;
    services/retrieval-service/evaluation/datasets/synthetic-se-v0.2/manifest.json) linh_blob=ed2ecf816b4a5625bf20ff9b625b3cd5aba3b72b ;;
    services/retrieval-service/evaluation/datasets/synthetic-se-v0.2/qrels.jsonl) linh_blob=a6070124896b6bd14279b13e5ed391ba6670ff2c ;;
    services/retrieval-service/evaluation/datasets/synthetic-se-v0.2/queries.jsonl) linh_blob=b3b082548be9a9b1f066a23e9b4e6fc1ce943868 ;;
    services/retrieval-service/evaluation/datasets/synthetic-se-v0.2/splits.json) linh_blob=f189a011bcecd25c15dd571c58d1912b3404bb46 ;;
    services/retrieval-service/evaluation/docs/synthetic-se-v0.2.md) linh_blob=3f6f754338b6ca180420454311d4e895df71742f ;;
    services/retrieval-service/tests/evaluation/test_dataset_v02.py) linh_blob=c006e96d8b1c3c6c9ff63d809681844a8a89350c ;;
    services/document-service/.env.example) linh_blob=fd4b62b6bca2ba96375613b246ba41719a3625cd ;;
    services/document-service/src/main/java/com/linh/document/configuration/EmbeddingConfiguration.java) linh_blob=8fea6da413ea2d8cf1b38791470c893b99dbc862 ;;
    services/document-service/src/main/java/com/linh/document/services/embedding/EmbeddingProfile.java) linh_blob=7a9cce139ceaa2e24c0cc997a8c37025bc3429c1 ;;
    services/document-service/src/main/java/com/linh/document/services/embedding/EmbeddingProvider.java) linh_blob=23741f219b8015699e09770b5bf902cceaf877a0 ;;
    services/document-service/src/main/java/com/linh/document/services/embedding/OpenAiEmbeddingProvider.java) linh_blob=9420a88378b9af492219f5cdba242713dd175167 ;;
    services/document-service/src/main/java/com/linh/document/services/extraction/impl/CommittedChunkReader.java) linh_blob=45e7d196ae039285cacaaebacd1186e6cbe980d9 ;;
    services/document-service/src/main/java/com/linh/document/services/extraction/impl/IndexPublication.java) linh_blob=e674570da9f39de5f71b012a991856fd0d215f5f ;;
    services/document-service/src/main/java/com/linh/document/repository/ExtractionMessageAuditRepository.java) linh_blob=672f48f189c4fd2175590a246a4242aaa022fda9 ;;
    services/document-service/src/test/java/com/linh/document/services/extraction/impl/IndexPublicationIntegrationTest.java) linh_blob=fb2abe1f0741a1907cee9e1abd0eeafac678c237 ;;
    services/document-service/src/main/java/com/linh/document/services/extraction/impl/VersionedEmbeddingWorker.java) linh_blob=71fe1300a69dd8dad272bbb2657af6a45dc257cf ;;
    services/document-service/src/main/java/com/linh/document/services/extraction/impl/CourseVectorSearch.java) linh_blob=33820e5a9181a17cee598a95ced8a3dc4dde7cd5 ;;
    services/document-service/src/main/java/com/linh/document/controller/VectorSearchController.java) linh_blob=1021ebdf7f473335545372375c746e8dfe640b5b ;;
    services/document-service/src/test/java/com/linh/document/services/extraction/impl/CourseVectorSearchIntegrationTest.java) linh_blob=648a7e77d64904a7f2df9a0e50dc65f153233557 ;;
    services/document-service/src/main/java/com/linh/document/services/extraction/impl/VersionedVectorStore.java) linh_blob=95dd9845457f93fc81fca4b191587bfcc07487d0 ;;
    services/document-service/src/main/resources/application.properties) linh_blob=f9111dadfd14767b944a620b4bc82574bab8d265 ;;
    services/document-service/src/test/java/com/linh/document/configuration/EmbeddingConfigurationTest.java) linh_blob=fdddac2765abf399b60730127ff406b4fd611ea0 ;;
    services/document-service/src/test/java/com/linh/document/services/embedding/OpenAiEmbeddingProviderTest.java) linh_blob=04909aa772210260c7d0c7f3e460c9270dc5b971 ;;
    services/document-service/src/test/java/com/linh/document/services/extraction/impl/CommittedChunkReaderIntegrationTest.java) linh_blob=81df2a407b22bc0b1a7709c2d68a16764fbd15c7 ;;
    services/document-service/src/test/java/com/linh/document/services/extraction/impl/VersionedEmbeddingWorkerIntegrationTest.java) linh_blob=6e056ceaf862d8d3d2bb747ae5d9a56902b0b30f ;;
    services/document-service/src/test/java/com/linh/document/services/extraction/impl/VersionedVectorStoreIntegrationTest.java) linh_blob=f162c641750d14ce39c978d522e2b975ea1eb55c ;;
    services/document-service/src/test/java/com/linh/document/services/queue/impl/DurableUploadExtractionIntegrationTest.java) linh_blob=afc6217047bcc1c951d857b4edffed38c019baf7 ;;
    services/retrieval-service/app/api/routes/health.py) linh_blob=fbae948ae829f6e283dd16523a5b594f1c3f0a7d ;;
    services/retrieval-service/app/api/routes/retrieval.py) linh_blob=e3d1f67e07c76e7be9019413e3aa8bbbac39fdae ;;
    services/retrieval-service/app/clients/document_httpx_factory.py) linh_blob=0a4b6248fb8b01c443186e2dacf1eaa0e45a099b ;;
    services/retrieval-service/app/clients/document_provider.py) linh_blob=69f53c66d0bba78866d95c522e45d45835d9fe1f ;;
    services/retrieval-service/app/main.py) linh_blob=ae4c78a6d98b7334fb8f6a0eb0e018613fddb77a ;;
    services/retrieval-service/evaluation/review/vi-queries.jsonl) linh_blob=ba8d423163fc1387a95d995e296c2bdacb10f10f ;;
    services/retrieval-service/evaluation/review_sheet.py) linh_blob=2e2649374119b2de917afdd36abdd8b81c33a40a ;;
    services/retrieval-service/evaluation/docs/annotation-guidelines.md) linh_blob=a998f5faa83870fdaa2ec9b176e195fe1134ef57 ;;
    services/retrieval-service/tests/evaluation/test_vi_review.py) linh_blob=79eaaafc20a0ad0101cd9f617e2dd018f565c294 ;;
    services/retrieval-service/tests/integration/test_retrieval_app_flow.py) linh_blob=8b04a9298c59fef09464c99a69b3bc9942ab866d ;;
    contracts/examples/document-vector-search.v1.json) linh_blob=e739cac4050301601292e30a3dc10fbb82f0467f ;;
    contracts/openapi/retrieval.v1.yaml) linh_blob=412b9dcebe67feaecd3d29cf52dcf59830313f61 ;;
    services/retrieval-service/app/api/schemas/retrieval.py) linh_blob=3393c00ecdb56c23186ab24911511121310b91e7 ;;
    services/retrieval-service/app/clients/document_client.py) linh_blob=051945f4a022277735be45c36e2045beccabb202 ;;
    services/retrieval-service/app/core/errors.py) linh_blob=9ec8fad61b98d2ceeac8d9373bbc5432199e0d1c ;;
    services/retrieval-service/app/retrieval/service.py) linh_blob=0fd5742dbb6ae53c03ebc491a78defdb268b47e0 ;;
    services/retrieval-service/docs/document-provider-contract-provisional.md) linh_blob=de0fe05aa37294f9f4e5cbec0f34c0d4fad99154 ;;
    services/retrieval-service/tests/contract/test_document_provider_contract.py) linh_blob=416485519299b30eaab7087242a72988a5905cf7 ;;
    services/retrieval-service/tests/contract/test_openapi_validation.py) linh_blob=ae23db0790cf7b8f2375509a09246fb5183613e1 ;;
    services/retrieval-service/tests/contract/test_retrieval_contract.py) linh_blob=bd60e096ace8204f226a6243446277e8646e0c6a ;;
    services/retrieval-service/tests/e2e/chat_driver.py) linh_blob=e37d02ec4e1f70993f065f1fdbbe345b3b2ba0f9 ;;
    services/retrieval-service/tests/e2e/test_chat_retrieval_document_flow.py) linh_blob=90b1b5f3324f9638c26eb709eb7e43f1649da210 ;;
    services/retrieval-service/tests/integration/test_reranked_search_flow.py) linh_blob=667f604046ac28641abf2289adfeda1b5fc62a0d ;;
    services/retrieval-service/tests/unit/test_document_client.py) linh_blob=5abfe52778b9253ebd0777e02d0466a383da9a0f ;;
    services/retrieval-service/tests/unit/test_schemas.py) linh_blob=8f2f8ae43a8fcd5fa38541abd234fb8027a1b7d0 ;;
    services/chat-service/tests/contract/test_retrieval_contract.py) linh_blob=7093c8dc4b439e0ba16dd0ae9c50533c153816aa ;;
  esac
  if [[ -n "$linh_blob" ]]; then
    if [[ "$(git ls-files --stage -- "$file" 2>/dev/null)" != "100644 $linh_blob 0"$'\t'"$file" ]] ||
       ! git diff --quiet -- "$file"; then
      echo "Unexpected Document/Retrieval content: $file"; exit 1
    fi
    continue
  fi
  case "$file" in
    # Person 04 chat-service closure files require exact reviewed regular-file blobs in the index and working tree.
    .github/workflows/chat-service.yml|.github/workflows/retrieval-service.yml|contracts/openapi/tenant-chat-quota.v1.yaml|services/chat-service/app/ai/answer_parser.py|services/chat-service/app/ai/answer_validator.py|services/chat-service/app/ai/llm/base.py|services/chat-service/app/ai/llm/errors.py|services/chat-service/app/ai/llm/factory.py|services/chat-service/app/ai/llm/providers/another_provider.py|services/chat-service/app/ai/llm/providers/openai_provider.py|services/chat-service/app/ai/llm/schemas.py|services/chat-service/app/ai/pipeline.py|services/chat-service/app/ai/prompts/loader.py|services/chat-service/app/ai/refusal_policy.py|services/chat-service/app/api/controllers/chat_controller.py|services/chat-service/app/api/controllers/llm_controller.py|services/chat-service/app/api/error_handlers.py|services/chat-service/app/api/middleware/request_id.py|services/chat-service/app/api/middleware/request_logging.py|services/chat-service/app/api/routes/health.py|services/chat-service/app/api/routes/llm.py|services/chat-service/app/core/constants.py|services/chat-service/app/core/exceptions.py|services/chat-service/app/core/logging.py|services/chat-service/app/core/pagination.py|services/chat-service/app/domain/entities/chat_operation.py|services/chat-service/app/domain/entities/conversation.py|services/chat-service/app/domain/entities/inference_usage.py|services/chat-service/app/domain/enums/conversation_status.py|services/chat-service/app/domain/enums/message_role.py|services/chat-service/app/domain/exceptions.py|services/chat-service/app/domain/repositories/chat_operation_repository.py|services/chat-service/app/domain/repositories/conversation_repository.py|services/chat-service/app/domain/repositories/feedback_repository.py|services/chat-service/app/domain/repositories/message_repository.py|services/chat-service/app/domain/repositories/usage_repository.py|services/chat-service/app/domain/value_objects/tenant_context.py|services/chat-service/app/evaluation/README.md|services/chat-service/app/evaluation/cli.py|services/chat-service/app/evaluation/dataset.py|services/chat-service/app/evaluation/dataset_loader.py|services/chat-service/app/evaluation/docs/labeling_guideline.md|services/chat-service/app/evaluation/metrics/answer_relevance.py|services/chat-service/app/evaluation/metrics/faithfulness.py|services/chat-service/app/evaluation/metrics/refusal_accuracy.py|services/chat-service/app/evaluation/metrics/summary.py|services/chat-service/app/evaluation/ports.py|services/chat-service/app/evaluation/report.py|services/chat-service/app/evaluation/reporters/csv_reporter.py|services/chat-service/app/evaluation/reporters/json_reporter.py|services/chat-service/app/evaluation/docs/rubric.md|services/chat-service/app/evaluation/runner.py|services/chat-service/app/evaluation/score_table.py|services/chat-service/tests/evaluation/test_score_table.py|services/chat-service/app/integrations/database/session.py|services/chat-service/app/integrations/database/unit_of_work.py|services/chat-service/app/integrations/final_authority.py|services/chat-service/app/integrations/tenant_authorization/client.py|services/chat-service/app/integrations/tenant_authorization/schemas.py|services/chat-service/app/main.py|services/chat-service/app/observability/audit.py|services/chat-service/app/observability/metrics.py|services/chat-service/app/observability/tracing.py|services/chat-service/app/providers/base.py|services/chat-service/app/providers/openai_compatible.py|services/chat-service/app/repositories/mongodb/chat_operation_repository.py|services/chat-service/app/repositories/mongodb/conversation_repository.py|services/chat-service/app/repositories/mongodb/usage_repository.py|services/chat-service/app/schemas/chat/request.py|services/chat-service/app/schemas/chat/response.py|services/chat-service/app/schemas/common.py|services/chat-service/app/schemas/conversation/response.py|services/chat-service/app/schemas/feedback/response.py|services/chat-service/app/schemas/llm.py|services/chat-service/app/services/conversation_service.py|services/chat-service/app/services/errors.py|services/chat-service/app/services/llm_service.py|services/chat-service/scripts/postgres_backfill.py|services/chat-service/scripts/reconcile_operations.py|services/chat-service/scripts/run_evaluation.py|services/chat-service/scripts/seed_evaluation_data.py|services/chat-service/tests/conftest.py|services/chat-service/tests/evaluation/test_dataset.py|services/chat-service/tests/evaluation/test_metrics.py|services/chat-service/tests/evaluation/test_report_cli.py|services/chat-service/tests/evaluation/test_runner.py|services/chat-service/tests/integration/test_chat_authorization.py|services/chat-service/tests/integration/test_chat_final_component.py|services/chat-service/tests/integration/test_chat_idempotency.py|services/chat-service/tests/integration/test_chat_usage_quota_mongo.py|services/chat-service/tests/integration/test_mongodb_principal_isolation.py|services/chat-service/tests/integration/test_postgres_backfill_mongo.py|services/chat-service/tests/unit/test_cited_refusal.py|services/chat-service/tests/unit/test_chat_authorization_policy.py|services/chat-service/tests/unit/test_chat_controller_idempotency.py|services/chat-service/tests/unit/test_chat_operation_repository.py|services/chat-service/tests/unit/test_chat_usage_quota.py|services/chat-service/tests/unit/test_final_authority_setting.py|services/chat-service/tests/unit/test_generate.py|services/chat-service/tests/unit/test_hardening_fixes.py|services/chat-service/tests/unit/test_health.py|services/chat-service/tests/unit/test_llm_adapter.py|services/chat-service/tests/unit/test_observability_metrics.py|services/chat-service/tests/unit/test_pagination.py|services/chat-service/tests/unit/test_postgres_backfill.py|services/chat-service/tests/unit/test_tenant_authorization_client.py|services/retrieval-service/README.md)
      case "$file" in
        .github/workflows/chat-service.yml) p04_blob=4202fc661c779f71a2da6806d6d113d383e013bd ;;
        .github/workflows/retrieval-service.yml) p04_blob=32e47ee6a22b188bfe20edae03029b64ef458245 ;;
        contracts/openapi/tenant-chat-quota.v1.yaml) p04_blob=2110ad4db4e0a68a47d409c04af1a1bfb8e5fbd2 ;;
        services/chat-service/app/ai/answer_validator.py) p04_blob=2efd35b1e2c38dfc9333839be9f7b979e4bf442e ;;
        services/chat-service/app/ai/llm/base.py) p04_blob=c84d8b5918c696df16479bea2058b51f3f6a96ce ;;
        services/chat-service/app/ai/answer_parser.py) p04_blob=42cfd1c00d1423710fb6286225cf26dc910b8bf2 ;;
        services/chat-service/tests/unit/test_cited_refusal.py) p04_blob=613990f3eab25c908655f8170f66d299d5666996 ;;
        services/chat-service/app/ai/llm/errors.py) p04_blob=73a632476c3a9e5610a75b7f2c754f7ca1fb2acd ;;
        services/chat-service/app/ai/llm/factory.py) p04_blob=d37429153638c4f2edc81dcf65a96596617b4f22 ;;
        services/chat-service/app/ai/llm/providers/another_provider.py) p04_blob=b99e69fb84dd5e7086b8988feddd53e1dd63b1d8 ;;
        services/chat-service/app/ai/llm/providers/openai_provider.py) p04_blob=d9ac460d1af738ab0fe7ba671284cf83463b9760 ;;
        services/chat-service/app/ai/llm/schemas.py) p04_blob=bd08741d8b6fd93544716ca9b8473396b43068bd ;;
        services/chat-service/app/ai/pipeline.py) p04_blob=19af9dad4e007b206ef6c04fd144e7cd01cc4028 ;;
        services/chat-service/app/ai/prompts/loader.py) p04_blob=353fe1ccf9b84051feb5cba7e3831fd32540b6ba ;;
        services/chat-service/app/ai/refusal_policy.py) p04_blob=869e568d4f6ab03f643bce6748593b8c3c97f612 ;;
        services/chat-service/app/api/controllers/chat_controller.py) p04_blob=36eb8cd368930f1409fb185980d272e01f2c66c8 ;;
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
        services/chat-service/app/domain/repositories/message_repository.py) p04_blob=6956bc85bfe91418cff8143ac674756ced909138 ;;
        services/chat-service/app/domain/repositories/usage_repository.py) p04_blob=1f4e55678f80e812f489dc742056b53f1eec5890 ;;
        services/chat-service/app/domain/value_objects/tenant_context.py) p04_blob=45b18453a3c646ef86288f5aa8ae3d9c63f4d04e ;;
        services/chat-service/app/evaluation/README.md) p04_blob=dcba6d201343b8d194f639af8944bec09f27854e ;;
        services/chat-service/app/evaluation/cli.py) p04_blob=03124e4862efb9e32996f345f765576ec657e033 ;;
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
        services/chat-service/app/evaluation/score_table.py) p04_blob=ff7f7d73ccaea2e40d82a95c387057e1b944c726 ;;
        services/chat-service/tests/evaluation/test_score_table.py) p04_blob=94d5a644d3966fc0dbe9e35dbed24cabdedf2acc ;;
        services/chat-service/app/integrations/database/session.py) p04_blob=57e0fa864454e068a5aa424722d9e63f29f9329e ;;
        services/chat-service/app/integrations/database/unit_of_work.py) p04_blob=ff4816f368e5541e6f13bafe7018cadff09b9e88 ;;
        services/chat-service/app/integrations/final_authority.py) p04_blob=f30c3264da1d9d56d4751813ef639508c6eefa89 ;;
        services/chat-service/app/integrations/tenant_authorization/client.py) p04_blob=4208cf42fb78e2c3d5aad1e95b805fc11c984b07 ;;
        services/chat-service/app/integrations/tenant_authorization/schemas.py) p04_blob=7347985f91f8b7500d467e9e5338559f5547d054 ;;
        services/chat-service/app/main.py) p04_blob=76dc8b87aaa467d413d96566d13ec7f979d2a63f ;;
        services/chat-service/app/observability/audit.py) p04_blob=72a9b548407318968beaebdab13e6643150fe8f9 ;;
        services/chat-service/app/observability/metrics.py) p04_blob=2d0f1ee6a23b5059c95e5a413c90cbd943cc2523 ;;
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
        services/chat-service/tests/evaluation/test_runner.py) p04_blob=1005cfa3f1e2b23bbf42488b259cdd898237ab01 ;;
        services/chat-service/tests/integration/test_chat_authorization.py) p04_blob=6a44cc30c6bad22dde1901ac182e4688bf99efb1 ;;
        services/chat-service/tests/integration/test_chat_final_component.py) p04_blob=46636622d0a44496cb1e068c5127706be93528a5 ;;
        services/chat-service/tests/integration/test_chat_idempotency.py) p04_blob=a776743802f02f6bddbabf09852a2abd46ac57b7 ;;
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
        services/chat-service/tests/unit/test_llm_adapter.py) p04_blob=a37c007e082d79471a03ca61f00aa0a2cf4d227a ;;
        services/chat-service/tests/unit/test_observability_metrics.py) p04_blob=bd68d5c141ed93a8919fdf115c8c3f54be5d814f ;;
        services/chat-service/tests/unit/test_pagination.py) p04_blob=cec172fbcef98a59a67f8b4f6fef1bede9f0f09f ;;
        services/chat-service/tests/unit/test_postgres_backfill.py) p04_blob=fa369375062dd5b24f2bac07e439e20248245443 ;;
        services/chat-service/tests/unit/test_tenant_authorization_client.py) p04_blob=76fa5500cb27c0fcfec8a68ed5877af6037f2170 ;;
        services/retrieval-service/README.md) p04_blob=d1d0c6c13ffa3a964524080aac9447beaf14fb16 ;;
      esac
      if [[ "$(git ls-files --stage -- "$file" 2>/dev/null)" != "100644 $p04_blob 0"$'\t'"$file" ]] ||
         ! git diff --quiet -- "$file"; then
        echo "Unreviewed Person 04 chat content: $file"; exit 1
      fi ;;
    # Frontend PR #52/#53/#62 files require exact reviewed regular-file blobs in the index and working tree.
    apps/web/.env.example|apps/web/Dockerfile|apps/web/README.md|apps/web/e2e/activity-audit.fixture.spec.ts|apps/web/e2e/ai-usage.fixture.spec.ts|apps/web/e2e/conversation-library.fixture.spec.ts|apps/web/e2e/course-document-writes.fixture.spec.ts|apps/web/e2e/demo.smoke.spec.ts|apps/web/e2e/document-versions.fixture.spec.ts|apps/web/e2e/evaluation.fixture.spec.ts|apps/web/e2e/notifications.fixture.spec.ts|apps/web/e2e/personal-documents.fixture.spec.ts|apps/web/e2e/storage-quota.fixture.spec.ts|apps/web/index.html|apps/web/nginx/default.conf.template|apps/web/playwright.activity-audit.config.ts|apps/web/playwright.ai-usage.config.ts|apps/web/playwright.config.ts|apps/web/playwright.conversation-library.config.ts|apps/web/playwright.course-writes.config.ts|apps/web/playwright.document-versions.config.ts|apps/web/playwright.evaluation.config.ts|apps/web/playwright.notifications.config.ts|apps/web/playwright.storage-quota.config.ts|apps/web/playwright.workspace.config.ts|apps/web/src/app/App.tsx|apps/web/src/app/routes.ts|apps/web/src/features/activityAudit/api/activityAuditApi.test.ts|apps/web/src/features/activityAudit/api/activityAuditApi.ts|apps/web/src/features/activityAudit/api/activityAuditApi.types.ts|apps/web/src/features/activityAudit/components/ActivityDetailDialog.tsx|apps/web/src/features/activityAudit/components/ActivityError.tsx|apps/web/src/features/activityAudit/components/ActivityFilters.tsx|apps/web/src/features/activityAudit/components/ActivityTable.tsx|apps/web/src/features/activityAudit/model/filters.test.ts|apps/web/src/features/activityAudit/model/filters.ts|apps/web/src/features/activityAudit/pages/ActivityAuditPage.test.tsx|apps/web/src/features/activityAudit/pages/ActivityAuditPage.tsx|apps/web/src/features/activityAudit/pages/activityAudit.css|apps/web/src/features/admin/pages/LiveOverviewPage.tsx|apps/web/src/features/aiUsage/api/aiUsageApi.test.ts|apps/web/src/features/aiUsage/api/aiUsageApi.ts|apps/web/src/features/aiUsage/api/aiUsageApi.types.ts|apps/web/src/features/aiUsage/components/AiUsageError.tsx|apps/web/src/features/aiUsage/components/AiUsageFilters.tsx|apps/web/src/features/aiUsage/components/QuotaCards.tsx|apps/web/src/features/aiUsage/components/UsageTable.tsx|apps/web/src/features/aiUsage/components/UsageTotals.tsx|apps/web/src/features/aiUsage/model/filters.test.ts|apps/web/src/features/aiUsage/model/filters.ts|apps/web/src/features/aiUsage/pages/AiUsagePage.test.tsx|apps/web/src/features/aiUsage/pages/AiUsagePage.tsx|apps/web/src/features/aiUsage/pages/aiUsage.css|apps/web/src/features/auth/model/authSession.test.ts|apps/web/src/features/auth/model/authSession.ts|apps/web/src/features/auth/model/signedInPath.ts|apps/web/src/features/auth/pages/AccountPage.tsx|apps/web/src/features/auth/pages/AuthPages.test.tsx|apps/web/src/features/auth/pages/LoginPage.tsx|apps/web/src/features/auth/pages/SignupPage.tsx|apps/web/src/features/conversationLibrary/api/conversationLibraryApi.test.ts|apps/web/src/features/conversationLibrary/api/conversationLibraryApi.ts|apps/web/src/features/conversationLibrary/api/conversationLibraryApi.types.ts|apps/web/src/features/conversationLibrary/components/ConversationDetailPanel.tsx|apps/web/src/features/conversationLibrary/components/ConversationErrorBanner.tsx|apps/web/src/features/conversationLibrary/components/ConversationFilterBar.tsx|apps/web/src/features/conversationLibrary/components/ConversationList.tsx|apps/web/src/features/conversationLibrary/components/conversationLibrary.css|apps/web/src/features/conversationLibrary/model/validation.test.ts|apps/web/src/features/conversationLibrary/model/validation.ts|apps/web/src/features/conversationLibrary/pages/ConversationLibraryPage.test.tsx|apps/web/src/features/conversationLibrary/pages/ConversationLibraryPage.tsx|apps/web/src/features/demo/components/DemoAuthPage.tsx|apps/web/src/features/demo/config/demoConfig.ts|apps/web/src/features/documentVersions/api/documentVersionsApi.test.ts|apps/web/src/features/documentVersions/api/documentVersionsApi.ts|apps/web/src/features/documentVersions/api/documentVersionsApi.types.ts|apps/web/src/features/documentVersions/components/DocumentVersionsSection.test.tsx|apps/web/src/features/documentVersions/components/DocumentVersionsSection.tsx|apps/web/src/features/documentVersions/components/ReplaceVersionForm.tsx|apps/web/src/features/documentVersions/components/VersionDetailPanel.tsx|apps/web/src/features/documentVersions/components/VersionErrorBanner.tsx|apps/web/src/features/documentVersions/components/VersionHistoryTable.tsx|apps/web/src/features/documentVersions/components/documentVersions.css|apps/web/src/features/documentVersions/model/validation.test.ts|apps/web/src/features/documentVersions/model/validation.ts|apps/web/src/features/documents/components/CourseUploadPanel.tsx|apps/web/src/features/documents/components/DocumentDetails.tsx|apps/web/src/features/documents/model/coursePdfValidation.test.ts|apps/web/src/features/documents/model/coursePdfValidation.ts|apps/web/src/features/documents/pages/CourseDocumentWrites.test.tsx|apps/web/src/features/documents/pages/LiveDocumentsPage.tsx|apps/web/src/features/evaluation/api/evaluationApi.test.ts|apps/web/src/features/evaluation/api/evaluationApi.ts|apps/web/src/features/evaluation/api/evaluationApi.types.ts|apps/web/src/features/evaluation/components/EvaluationHistoryCard.tsx|apps/web/src/features/evaluation/components/EvaluationRunPanel.tsx|apps/web/src/features/evaluation/components/EvaluationSetModal.tsx|apps/web/src/features/evaluation/config/evaluationConfig.ts|apps/web/src/features/evaluation/model/evaluationHelpers.test.ts|apps/web/src/features/evaluation/model/evaluationHelpers.ts|apps/web/src/features/evaluation/pages/LiveEvaluationPage.test.tsx|apps/web/src/features/evaluation/pages/LiveEvaluationPage.tsx|apps/web/src/features/notifications/api/notificationsApi.test.ts|apps/web/src/features/notifications/api/notificationsApi.ts|apps/web/src/features/notifications/api/notificationsApi.types.ts|apps/web/src/features/notifications/components/NotificationBell.test.tsx|apps/web/src/features/notifications/components/NotificationBell.tsx|apps/web/src/features/notifications/components/NotificationsInboxPanel.tsx|apps/web/src/features/notifications/config/notificationsConfig.ts|apps/web/src/features/notifications/model/useNotificationsInbox.ts|apps/web/src/features/notifications/pages/NotificationsPage.tsx|apps/web/src/features/personalDocuments/api/personalApi.test.ts|apps/web/src/features/personalDocuments/api/personalApi.ts|apps/web/src/features/personalDocuments/api/personalDocument.test.ts|apps/web/src/features/personalDocuments/api/personalDocument.ts|apps/web/src/features/personalDocuments/components/CourseLabel.tsx|apps/web/src/features/personalDocuments/components/PersonalDetails.tsx|apps/web/src/features/personalDocuments/components/RemovalNotice.tsx|apps/web/src/features/personalDocuments/components/UploadForm.tsx|apps/web/src/features/personalDocuments/model/files.ts|apps/web/src/features/personalDocuments/model/library.ts|apps/web/src/features/personalDocuments/pages/PersonalDocumentsPage.test.tsx|apps/web/src/features/personalDocuments/pages/PersonalDocumentsPage.tsx|apps/web/src/features/personalDocuments/pages/personalDocuments.css|apps/web/src/features/storage/components/StorageQuotaCard.test.tsx|apps/web/src/features/storage/components/StorageQuotaCard.tsx|apps/web/src/features/storage/model/storageFormatting.ts|apps/web/src/features/storage/model/storageQuotaErrors.test.ts|apps/web/src/features/storage/model/storageQuotaErrors.ts|apps/web/src/features/workspace/api/workspaceApi.test.ts|apps/web/src/features/workspace/api/workspaceApi.ts|apps/web/src/features/workspace/api/workspaceApi.types.ts|apps/web/src/features/workspace/api/workspaceRequest.ts|apps/web/src/features/workspace/config/workspaceConfig.ts|apps/web/src/features/workspace/model/tenantScope.ts|apps/web/src/features/workspace/model/useShellTenant.ts|apps/web/src/features/workspace/pages/WorkspacePage.test.tsx|apps/web/src/features/workspace/pages/WorkspacePage.tsx|apps/web/src/shared/layout/LiveShell.tsx|apps/web/src/shared/layout/RoleWorkspace.tsx|apps/web/src/shared/theme/styles.css|apps/web/src/shared/ui/Icon.tsx|apps/web/src/shared/ui/Primitives.tsx|apps/web/src/test/activityAuditFixtures.ts|apps/web/src/test/aiUsageFixtures.ts|apps/web/src/test/conversationLibraryFixtures.ts|apps/web/src/test/documentVersionsFixtures.ts|apps/web/src/test/evaluationFixtures.ts|apps/web/src/test/personalFixtures.ts|apps/web/src/test/workspaceFixtures.ts|apps/web/src/vite-env.d.ts|apps/web/test/gateway-deployment.test.mjs)
      case "$file" in
        apps/web/.env.example) fe01_blobs="89bc8ddadd19c434ecf2509bca955329167eb90d 3222e8593f1187fe6f50ee5653f3c9ad71e0ee0f 41f83cec5b30f5b3aa10c1db4818fdde9ed06c14 a74c9aeb9d46d2d4f653a5715093498bbb140119 168a4487264bca8a7b5449280c761e4372398396 eb0733d7e56d03455adcc98a343ed4cf28f915b4 14da21acf7bd6b88ff3e53eb0afad47ed99f282e 0e80493340c084ce8b09e3ebd43eb97c4c416059 ea2eaf5f0ff900d435435ec7105153e747ba1cb6 4f924a1ca3a6e8eebdda18b6879691b28a6acd80" ;;
        apps/web/Dockerfile) fe01_blobs="a2f15abb81ab51724b5fe3e879a3ad26c3b5a35e 84ae70300e95588ce107175abb2840b18cd1fe97 e108a43bfef7bc91c051b2f41e4d5d903c5e9f0a f3459025486211600b0957da819792a6bd1bf645 50e91e90ec4cefdc393af5cf8e890cc248db9041 611d1e91f18b0d1ecd7d4669724e1111109c6416 357b1e54c3c0a4e1e9ea66c762f949daa8c65e04 a86237936ef9b240f42fb6c221f2c7a6c32e4382 62f0a92e5df3c905ab75234046e948149a84ec23 262f402172eb87af9e11247a4eadd9b6e7545fea" ;;
        apps/web/README.md) fe01_blobs="b6279855ca09ed2c230646b2b13ef4a8b6024a80 d8a2c594f1f4d1b5ffcbee1d8a9b0cafa33e0f6e aae41a759d1fbecbc7e5e571d0a19abfe32e4190 f8448a11a5e71b2fe7b019f871157b4c33c2c3a0 8582fb3e5aec8af09c0a65e517706af674736742 c29e10e71f52d93b09efcf91b59c6ca370a25568 e694ddc831251a8d076c8f36890bde2e58281e36 c0bf4e48173381bc240c053b944013cf453a0077 b09b467a4d779ae400140010e56c21946d1ea203 de9156d9a0387ab792191b0ffe616d6325c97e36" ;;
        apps/web/e2e/activity-audit.fixture.spec.ts) fe01_blobs="0de1e14c45f39afc986cbb583385d6993562bc44" ;;
        apps/web/e2e/ai-usage.fixture.spec.ts) fe01_blobs="dad37e7d0e882f6163c9e5c5b8b205ab08edc0d4" ;;
        apps/web/e2e/conversation-library.fixture.spec.ts) fe01_blobs="5a9737956f5291d4772105e223f63e2ec75462cc" ;;
        apps/web/e2e/course-document-writes.fixture.spec.ts) fe01_blobs="d892c0681ee9f7cd9313decb7a0eb6c033b1d2a1" ;;
        apps/web/e2e/demo.smoke.spec.ts) fe01_blobs="3de7e14717c48cf028f6def1169812118a733e6c" ;;
        apps/web/e2e/document-versions.fixture.spec.ts) fe01_blobs="f97057d9583bc3c75b508a4183644813d22a6b9c" ;;
        apps/web/e2e/evaluation.fixture.spec.ts) fe01_blobs="3ab2632e6498764c0cdcbfeb61c3cd1783cff4d7" ;;
        apps/web/e2e/notifications.fixture.spec.ts) fe01_blobs="6c4aaa3969c253b26115e117d6b792492ec77d6b" ;;
        apps/web/e2e/personal-documents.fixture.spec.ts) fe01_blobs="ab93696b9e227ce687648ef9e0d346e1a102d7c7" ;;
        apps/web/e2e/storage-quota.fixture.spec.ts) fe01_blobs="b109f21ca1baea664978204c1fcce8fb503144ca" ;;
        apps/web/index.html) fe01_blobs="a2e926fddf2b3163b55a4a64849c3db6bf634dc0" ;;
        apps/web/nginx/default.conf.template) fe01_blobs="5b6c8588ec64d7304419bf9dad940947bd5ce289 70432d718cf55ba371296216f290c3dcf8281f0d 3c7f80b2d973e4c618d7f0cb1278dbc92dea0be8 31150ac1ae6a7c1d813ea07f16e316ddb8d9e875 7419bf4b42a1abb3067173610ce2976e4c9cff53 5e1b65060e4b509d4bf350da924317b5c0858e17 ebef9ff7c5a5db37236ed26257201040980748d9 bea61e4f827c549c1c198bf0373832bc829be896" ;;
        apps/web/playwright.activity-audit.config.ts) fe01_blobs="e69eacab48451110e5d1c92ea86d36884003b6ac" ;;
        apps/web/playwright.ai-usage.config.ts) fe01_blobs="df14299acaa36d0ee92ac58c8c475fb9eb345bbc" ;;
        apps/web/playwright.config.ts) fe01_blobs="601116e249baa3ebfdb157e7076b733f29b8c0dc 4bc0c732fb70c42cb89021d0b0162c1dceac15b9 69b0a29f065aa1685de1890da07b4594dfe84f53 8f749466ef4a2cc96fe674277c2be32379c4f320 52cd1d39e7e6938612db8f2818b49773793cdfee 1535a4aa40b672a5c4b2890eba7065cac9310489 251fe30074fdecf09e2f496acd4f75105649faf7 0efde1564a3bebb5fb64533422caeffce836246e 63f9700d0319de533b275955907cd506f7100a72 3885fc214f9adb988b102d07784f84556cb0ac6d" ;;
        apps/web/playwright.conversation-library.config.ts) fe01_blobs="c412b5580410856256ee035cb71d0dfb89723771" ;;
        apps/web/playwright.course-writes.config.ts) fe01_blobs="33cb1bbe20a20373254713832a6fcd9871679435" ;;
        apps/web/playwright.document-versions.config.ts) fe01_blobs="276c17b6208275abb61f97c81519a5b5e5d1c41b" ;;
        apps/web/playwright.evaluation.config.ts) fe01_blobs="597557ab139b5b6d1b900652c152218611be3a91" ;;
        apps/web/playwright.notifications.config.ts) fe01_blobs="a4ead83ab60846ba91042e30844e186fe8c98712" ;;
        apps/web/playwright.storage-quota.config.ts) fe01_blobs="4dd124b5c6dcd89db5408a80e4091f2d01da22a5" ;;
        apps/web/playwright.workspace.config.ts) fe01_blobs="f5abccf5c5b7ccacdf7facb868a58069b1924087" ;;
        apps/web/src/app/App.tsx) fe01_blobs="f8702629a1a1a2164b7dd579788b8e4f8076250a 1582cb20e16477515c64bd628dfd9e03c1c65445 444f41a639a22bfd0d8b092e31e3df90390b126c" ;;
        apps/web/src/app/routes.ts) fe01_blobs="e72588167810a4692e9dc317f8052fe07eebadb9" ;;
        apps/web/src/features/activityAudit/api/activityAuditApi.test.ts) fe01_blobs="c41410339b9cdc367152b584d4b8a632d217a5de" ;;
        apps/web/src/features/activityAudit/api/activityAuditApi.ts) fe01_blobs="1f6e53d65d50dd6b39c897d8ecd53e4b5f72f305" ;;
        apps/web/src/features/activityAudit/api/activityAuditApi.types.ts) fe01_blobs="4c94f7efdc97cd51aab57b96539dbd1857b26166" ;;
        apps/web/src/features/activityAudit/components/ActivityDetailDialog.tsx) fe01_blobs="4e275643f4be90197204c38948599e8cb2f0c866" ;;
        apps/web/src/features/activityAudit/components/ActivityError.tsx) fe01_blobs="85ac26e38f1f35507491d6cdce2b77dd796788e7" ;;
        apps/web/src/features/activityAudit/components/ActivityFilters.tsx) fe01_blobs="1472271fa47d4a29f5c6afc0db4e8c9bc0f323f8 eeb03e3263f251b1ae52d76bbdcaaf7035b366f3" ;;
        apps/web/src/features/activityAudit/components/ActivityTable.tsx) fe01_blobs="405a1fd47ccce85fbcbb1a0fcfe9370dcf6d0ef1 656dda30002a2eecbab3d66da31d145a9b18e17c" ;;
        apps/web/src/features/activityAudit/model/filters.test.ts) fe01_blobs="e44236bc724bdca757226ce87b1ba7d3f86ec641" ;;
        apps/web/src/features/activityAudit/model/filters.ts) fe01_blobs="4ecb80d81555ce9db86efb25084987d3cbeddc1b a39acbd986148d9c3c8fdde8c86cde33bb3e43ba" ;;
        apps/web/src/features/activityAudit/pages/ActivityAuditPage.test.tsx) fe01_blobs="e5267803e2ebc7c0522b54640e5e9a3fb141b2bc" ;;
        apps/web/src/features/activityAudit/pages/ActivityAuditPage.tsx) fe01_blobs="8a9791f06d7d062ad94353c5feadf4386ac56923 6b6bbe7ffdb6e4c7b86c4e4943a0933917b65615" ;;
        apps/web/src/features/activityAudit/pages/activityAudit.css) fe01_blobs="12e21727bd112cdf5662c0c62bb2cc71150d6e69" ;;
        apps/web/src/features/admin/pages/LiveOverviewPage.tsx) fe01_blobs="8edda0802d208fad95ea5220619079ff2515d04d" ;;
        apps/web/src/features/aiUsage/api/aiUsageApi.test.ts) fe01_blobs="d9b642d08f39dd907329c842d23500d9c6452db9" ;;
        apps/web/src/features/aiUsage/api/aiUsageApi.ts) fe01_blobs="82472d9e5912be3e8f92a464bf47fa5da316e4ef" ;;
        apps/web/src/features/aiUsage/api/aiUsageApi.types.ts) fe01_blobs="ea95ea6bd048cbf61257e9b321af405d25d2d0ac" ;;
        apps/web/src/features/aiUsage/components/AiUsageError.tsx) fe01_blobs="a150526e07c1bc65b4af00748d0ceada8106085b" ;;
        apps/web/src/features/aiUsage/components/AiUsageFilters.tsx) fe01_blobs="418dffc42ebaa41120b8ad35c0a53969d5559be6 a5c4183cd2d36c75ba59dce424d45aebb19960d5" ;;
        apps/web/src/features/aiUsage/components/QuotaCards.tsx) fe01_blobs="a27213873fec1c0274b17bf48543e3de68ea33a6 ce6c241130bc6b106e81a3f7d6fc82038128d04a" ;;
        apps/web/src/features/aiUsage/components/UsageTable.tsx) fe01_blobs="aff466353f64c00b744aedcc67be34ce6e3a6383 f7eec76a386b0e335e9c4519d4771d84fc02923f" ;;
        apps/web/src/features/aiUsage/components/UsageTotals.tsx) fe01_blobs="c54c1752d90d89e25737ed6c3566369bd59b0582 d99fa25a8edb75eaf13e5475eb93e0ca59aa54a1" ;;
        apps/web/src/features/aiUsage/model/filters.test.ts) fe01_blobs="0e78692efbb027730d468461c1215f8b7d71d438" ;;
        apps/web/src/features/aiUsage/model/filters.ts) fe01_blobs="b688d26e6c8cb85d9eae1e4b9a4a1953c7f9d79b" ;;
        apps/web/src/features/aiUsage/pages/AiUsagePage.test.tsx) fe01_blobs="22ad6526731d2c4705dd7971327856256a4d061b" ;;
        apps/web/src/features/aiUsage/pages/AiUsagePage.tsx) fe01_blobs="c5d01b86cf10f73c24cfe33fde989134cd0b7968 de16740cdafaa563670d6a76b2a7b13e205f7e3e" ;;
        apps/web/src/features/aiUsage/pages/aiUsage.css) fe01_blobs="188fb34c4ffb579fc81551aee2e29722b2823660" ;;
        apps/web/src/features/auth/model/authSession.test.ts) fe01_blobs="48c09f5f7cbf1c54810f51fff2807dd0783ed835 5803e6c2ebe2df9ba159685eee0d4d8784641ae0 8d5491e816611596a4c7e02e4065c32cd21c7188" ;;
        apps/web/src/features/auth/model/authSession.ts) fe01_blobs="76f1114e1594d0bae1c6d65fba1fb6536b2b3116 42313a11d1601f4bfc2ddbc90b537816c9d98203" ;;
        apps/web/src/features/auth/model/signedInPath.ts) fe01_blobs="e3109d4da9dddf96292eb0e52f11864953b8227a" ;;
        apps/web/src/features/auth/pages/AccountPage.tsx) fe01_blobs="cf13d923e0d49371f7bfaac066d1c085b04c9764 050528ee75392be491ee7b292ed124ae6849a925 b77938be60d6bec2945c000f24e8e174653798ac 908510d862a38cfd195934332f410b8fe0702993 141f6a5ff1a3655fd1eaa1f91550a707fa1d2284 c01bdc7346f3af009da3232e70d43f4fee4c6548 bdc01e4a2a56fd035b3cb7817d2fa373c88697b0" ;;
        apps/web/src/features/auth/pages/AuthPages.test.tsx) fe01_blobs="d003520a17d6bf90c5b10315b83c21a89faaa63f" ;;
        apps/web/src/features/auth/pages/LoginPage.tsx) fe01_blobs="3d173f3a861812765d575d10edbfe5a7bc66e415" ;;
        apps/web/src/features/auth/pages/SignupPage.tsx) fe01_blobs="b7b33e29632e923f09c4889ff1234cb082b0fc43" ;;
        apps/web/src/features/conversationLibrary/api/conversationLibraryApi.test.ts) fe01_blobs="0a17ce70c744df1d06f689204dffad065980e28f" ;;
        apps/web/src/features/conversationLibrary/api/conversationLibraryApi.ts) fe01_blobs="c6bbb8470f854de668d5ccf0c520be9425cfe430" ;;
        apps/web/src/features/conversationLibrary/api/conversationLibraryApi.types.ts) fe01_blobs="2357a15a1ad8710080d6c986aec48be7f6fc0311" ;;
        apps/web/src/features/conversationLibrary/components/ConversationDetailPanel.tsx) fe01_blobs="87a1dba29d16bf810cb8caa060f1648570fc30d4 38f4a98bf6e86c075467e9ea6d804a638f7ddd6c" ;;
        apps/web/src/features/conversationLibrary/components/ConversationErrorBanner.tsx) fe01_blobs="7582b6d38f856dbadfeae57fb521edd7ac468915" ;;
        apps/web/src/features/conversationLibrary/components/ConversationFilterBar.tsx) fe01_blobs="67493d7bb62a74acbeba133adbb69ef86e347ce2" ;;
        apps/web/src/features/conversationLibrary/components/ConversationList.tsx) fe01_blobs="4e3afeb3a7932ad51823c5a1044091bc483ccb16" ;;
        apps/web/src/features/conversationLibrary/components/conversationLibrary.css) fe01_blobs="214af2bde59118433c49173ab266c98fafc19b0d" ;;
        apps/web/src/features/conversationLibrary/model/validation.test.ts) fe01_blobs="eb4aff7811cda89715adcf019f3faf028e6c7d86" ;;
        apps/web/src/features/conversationLibrary/model/validation.ts) fe01_blobs="ec5d3f6239d7504b9b48212ccc63634a41f706b7" ;;
        apps/web/src/features/conversationLibrary/pages/ConversationLibraryPage.test.tsx) fe01_blobs="8e73bc9c61e19dc56f1f205ba855f7c6d7cc5181" ;;
        apps/web/src/features/conversationLibrary/pages/ConversationLibraryPage.tsx) fe01_blobs="5e754bbe0d769358d58127d58424501cc6460d89" ;;
        apps/web/src/features/demo/components/DemoAuthPage.tsx) fe01_blobs="e8f2f4536b7727c5969c3ae7e43baec71a8c912f" ;;
        apps/web/src/features/demo/config/demoConfig.ts) fe01_blobs="5d00db981d568cec45fe40fdad743110fb475f07" ;;
        apps/web/src/features/documentVersions/api/documentVersionsApi.test.ts) fe01_blobs="06736ae91ca32b297f7a3f009e5dcd2208a500b9" ;;
        apps/web/src/features/documentVersions/api/documentVersionsApi.ts) fe01_blobs="316a34578650a517b295c8638a2f04271dad1f5b" ;;
        apps/web/src/features/documentVersions/api/documentVersionsApi.types.ts) fe01_blobs="e3898e7c879127ba27d6363d158093b6c7a8a1c6" ;;
        apps/web/src/features/documentVersions/components/DocumentVersionsSection.test.tsx) fe01_blobs="1952fba3e1b9f7bdaed30dadc000fe5da57473ef" ;;
        apps/web/src/features/documentVersions/components/DocumentVersionsSection.tsx) fe01_blobs="2b567734cdceb30f331d79b4703e57913c1bb108" ;;
        apps/web/src/features/documentVersions/components/ReplaceVersionForm.tsx) fe01_blobs="49838b4ea58aaa5d1caaaf9bc303fbfeb71fd585" ;;
        apps/web/src/features/documentVersions/components/VersionDetailPanel.tsx) fe01_blobs="9c10abce8eb922284720f852d5702955518f76d3 6f0370a8628a041162a22bb7e846d7ac9efa5f49" ;;
        apps/web/src/features/documentVersions/components/VersionErrorBanner.tsx) fe01_blobs="a9a0b4b2a7aaabfd6a9ea5c3bdf8386789be6e0a" ;;
        apps/web/src/features/documentVersions/components/VersionHistoryTable.tsx) fe01_blobs="b0f41ab611dcafa7d764a8c53c51cc9e70970c0e 920988f1484b018e86d1d26ed99adafb9e7ed9a1" ;;
        apps/web/src/features/documentVersions/components/documentVersions.css) fe01_blobs="4a55a48b08712f16b2bd546e7cd37ecb7737eba4" ;;
        apps/web/src/features/documentVersions/model/validation.test.ts) fe01_blobs="391b864848d305b6276f640b5da17dd0c4dcddca" ;;
        apps/web/src/features/documentVersions/model/validation.ts) fe01_blobs="a5bd330cd97282995a37962a085e6e8ac83c5824" ;;
        apps/web/src/features/documents/components/CourseUploadPanel.tsx) fe01_blobs="aa2b080703a9dc426b76fba479b31bd463e465e0 5482cd813db91154733ec94cbe959aab31eed612" ;;
        apps/web/src/features/documents/components/DocumentDetails.tsx) fe01_blobs="2f5ad27174f0830a153a560ecffe88876a088021 e7fe7d40cec91801941bae572fa5c46bd98836e0 e9fe07c2736b0e8d4c44b697844b93d1b1be4580" ;;
        apps/web/src/features/documents/model/coursePdfValidation.test.ts) fe01_blobs="73e7fd505fc19f5928954a7b011f92cc3f8b6c57" ;;
        apps/web/src/features/documents/model/coursePdfValidation.ts) fe01_blobs="8729650373b5f5da054314b6d2210c6ebb85d81c" ;;
        apps/web/src/features/documents/pages/CourseDocumentWrites.test.tsx) fe01_blobs="15bf9d34841ca809fae045727dceb79213d78b77" ;;
        apps/web/src/features/documents/pages/LiveDocumentsPage.tsx) fe01_blobs="02f25cf3f67fac466ed7c2d3e3b653027d09b7ed 8659dea63a42c788f2c2b7f6f10030c9da0d9639 fdf02bc4118002c59304a508dc259adde7bee098" ;;
        apps/web/src/features/evaluation/api/evaluationApi.test.ts) fe01_blobs="edbb8f9605e18848aef86a24115de89a8fb7c922" ;;
        apps/web/src/features/evaluation/api/evaluationApi.ts) fe01_blobs="a7da9e2427e7b43f57364fe92008887818210d92" ;;
        apps/web/src/features/evaluation/api/evaluationApi.types.ts) fe01_blobs="30e4554a1a51811638c09d3cbbbb3a730e5415b4" ;;
        apps/web/src/features/evaluation/components/EvaluationHistoryCard.tsx) fe01_blobs="eb54c9104b5a61502a90907e28be2e2efba8dca8" ;;
        apps/web/src/features/evaluation/components/EvaluationRunPanel.tsx) fe01_blobs="9d0fcf0c0d0963a3042f96bd5d4f1738c6a3355c" ;;
        apps/web/src/features/evaluation/components/EvaluationSetModal.tsx) fe01_blobs="a4d2742b58291cb86450edfc23b1ece82bf30176" ;;
        apps/web/src/features/evaluation/config/evaluationConfig.ts) fe01_blobs="6a4246494a73e56c0a2ef5a2bde79b62b5d844ec" ;;
        apps/web/src/features/evaluation/model/evaluationHelpers.test.ts) fe01_blobs="6747485eb39e2206d9cab598e8823bb097091118" ;;
        apps/web/src/features/evaluation/model/evaluationHelpers.ts) fe01_blobs="7773bf1685f7e5e06fba6f5db21cc771bbbb5c55" ;;
        apps/web/src/features/evaluation/pages/LiveEvaluationPage.test.tsx) fe01_blobs="4e45b597f15480de3da24cb3fa0837f339bdf82f a65d1e8917cec4fc8d2aa0915bd5b7533578cacc" ;;
        apps/web/src/features/evaluation/pages/LiveEvaluationPage.tsx) fe01_blobs="ac008673206bf13d86fbd75c0304f5741a6ced6d f42dd8c6645eb29d10fa54ab89ef25e31ebb32f6" ;;
        apps/web/src/features/notifications/api/notificationsApi.test.ts) fe01_blobs="d04d3364bc4b1f9775e4faa48075553720b7c9cc" ;;
        apps/web/src/features/notifications/api/notificationsApi.ts) fe01_blobs="fa42e267aca2da6debd1611537527192c2beed69 e831b94030f9b0e076cf4419cceaa8f81cb5e9f4" ;;
        apps/web/src/features/notifications/api/notificationsApi.types.ts) fe01_blobs="0bed99e4db4ff0894ed709ec2b6bb0421ea022f1 f39acaf205fef25c8e5dce6dbcfaa3100e5ea5dc" ;;
        apps/web/src/features/notifications/components/NotificationBell.test.tsx) fe01_blobs="e77f579816c5ac5b88dd184be666823b3d7d7bcb 8cab4d67cfcb0c16f2f70db821d48c272a31c228" ;;
        apps/web/src/features/notifications/components/NotificationBell.tsx) fe01_blobs="b3220b3a9cd201e228ed563354763b07a2ead302 07e7c62836c540abf93ab96c00f4920bd6c65b00" ;;
        apps/web/src/features/notifications/components/NotificationsInboxPanel.tsx) fe01_blobs="2dbee69f929a7fbc5afae3a6fc014f0581f75c91 0f563e5795754b690cdc19e6510632e0f4271734 b91776caf87e17367bb7b22fd716ea88ee60f372" ;;
        apps/web/src/features/notifications/config/notificationsConfig.ts) fe01_blobs="0417968715761e7759abe67e9cf0dca873f7c700" ;;
        apps/web/src/features/notifications/model/useNotificationsInbox.ts) fe01_blobs="3a2c0391c364a832514b4067d055392e9a0a43e2" ;;
        apps/web/src/features/notifications/pages/NotificationsPage.tsx) fe01_blobs="59b9fbecc1e2e9ac4abb21f7779e474c5eb293c7 cc37a94214c9d4a3ef8470ff1dad3bae1c90649c" ;;
        apps/web/src/features/personalDocuments/api/personalApi.test.ts) fe01_blobs="2c2a07c46cea6fadac6bb2eba5bc1c5d4628dd7a" ;;
        apps/web/src/features/personalDocuments/api/personalApi.ts) fe01_blobs="7771faa2aecd2a572c7890725b08eed4ba6486af" ;;
        apps/web/src/features/personalDocuments/api/personalDocument.test.ts) fe01_blobs="4fa5e6eacccf626ad2b9015010d12a2266a74c0c" ;;
        apps/web/src/features/personalDocuments/api/personalDocument.ts) fe01_blobs="afd7740217c7d3aab77e5cd27ee66ccdc7796ef9" ;;
        apps/web/src/features/personalDocuments/components/CourseLabel.tsx) fe01_blobs="f91897908a780c7eaf63113121feecf799d3a465" ;;
        apps/web/src/features/personalDocuments/components/PersonalDetails.tsx) fe01_blobs="fb5a836a9d3025d2fbf8352be5c21ca52a5f13e1" ;;
        apps/web/src/features/personalDocuments/components/RemovalNotice.tsx) fe01_blobs="54741f4fe1d3ab351a6586a226966c7426988e5f" ;;
        apps/web/src/features/personalDocuments/components/UploadForm.tsx) fe01_blobs="28de532854a97d741a2200d9b6e001954799d06e 8b36e2b62e2f49a5c227caf3613e0dde83cb7e3c" ;;
        apps/web/src/features/personalDocuments/model/files.ts) fe01_blobs="8a48d742665c5be7d6c5f795537f666737fa9ac1" ;;
        apps/web/src/features/personalDocuments/model/library.ts) fe01_blobs="eb0ed069988bc099b4b20e2eda81bd636e435534" ;;
        apps/web/src/features/personalDocuments/pages/PersonalDocumentsPage.test.tsx) fe01_blobs="bc8d4785d5d98cd64bab8a0158f74348255c6d8a" ;;
        apps/web/src/features/personalDocuments/pages/PersonalDocumentsPage.tsx) fe01_blobs="d1295fa4ab132b5fccb2c8f115a0c598b73e841b f83ba299fbcb84aff713d4426a5ff6771f3b1914" ;;
        apps/web/src/features/personalDocuments/pages/personalDocuments.css) fe01_blobs="014497ea1969d205f3a745ad5f9c7079652076e6" ;;
        apps/web/src/features/storage/components/StorageQuotaCard.test.tsx) fe01_blobs="9cdbe002e0bc80d06b6c2244e7efe462f329115f a56576b797c8ce229b3587480b2e7643bb674398" ;;
        apps/web/src/features/storage/components/StorageQuotaCard.tsx) fe01_blobs="45c9a0b659caf64d27e876b254821549445845bd" ;;
        apps/web/src/features/storage/model/storageFormatting.ts) fe01_blobs="3283769a35be7e1e12b7bed0413f4631fbb2142e" ;;
        apps/web/src/features/storage/model/storageQuotaErrors.test.ts) fe01_blobs="acde3dd5e1e619f3e17b36f4a6a9dba7ad441dcd" ;;
        apps/web/src/features/storage/model/storageQuotaErrors.ts) fe01_blobs="f97a9aa7349df5f616ea7cf4ba9340f5be63cd4d" ;;
        apps/web/src/features/workspace/api/workspaceApi.test.ts) fe01_blobs="c1c5d1c8479ad72684c615c68860f3f92b54382c d45889692e829769eedfd02970f9b79b4034ee1e" ;;
        apps/web/src/features/workspace/api/workspaceApi.ts) fe01_blobs="20d71881a9ee5a12b932bf76aa5e8f16ffb0a5ea e5a1b80a02e35dae30d92141c525b9c61020923f de37faa6500e362a10ccfac6513760350493f17d 34e886c0ddccc8ab45aa3c3359b378ef5ba0f260" ;;
        apps/web/src/features/workspace/api/workspaceApi.types.ts) fe01_blobs="37f6c83353635f87d3f8eb531b9d7d522323074c 2e547f5554f5472a93440d38885895187b557323" ;;
        apps/web/src/features/workspace/api/workspaceRequest.ts) fe01_blobs="50874f1a06e5c1c6679468d3f887643ee4df8e3c" ;;
        apps/web/src/features/workspace/config/workspaceConfig.ts) fe01_blobs="42906e9121d8e520b89e7585ecc031b65f5cb7b1 d7d9823605cab914865a678af52e18b1e11ce22a e354a44bb829debcbd88114893b92fc5264a716b 52eaa74cbc43556a4bbc5493dd5b848ce5037338 4a386c48521cf17fcc9a636dc398da2b87d124ad cb5c6045beb98271314d543d3b2e24a902c201a9 ab0e7ca57187eafa1d486377b6f5bc403a50679f e2fe94e57dc81756a8518abe815e13aa2e02bb54" ;;
        apps/web/src/features/workspace/model/tenantScope.ts) fe01_blobs="6f15c9db6552533efda1d3ab62fbe1c968f9a441" ;;
        apps/web/src/features/workspace/model/useShellTenant.ts) fe01_blobs="8abe3f236594973d57adca08dc41f68b549b7233" ;;
        apps/web/src/features/workspace/pages/WorkspacePage.test.tsx) fe01_blobs="d0c6298984c643bf8f1e24dd962be67a7753897a" ;;
        apps/web/src/features/workspace/pages/WorkspacePage.tsx) fe01_blobs="fdb7bd8de9f9651271e74427ea9b8c139142097f d7b3fd427021e9cc42a12914b80bbfc3368d2791 70cfa2cf1d63f892f3612f5b9a2ef72c2df66d97 5ea0cb953629b2ece06d365692e5b1fdb5480ba7 9da80cbacb9bfafc34493db2780d07ca923f88de 72819705c547d1439fb2997e0e44b94ccb505cd3 b19f84b9bb3a1e91965f96f7d3ec6d20ce95ef82 d935c969e0fa21f94fe6df63f20f9cac5207e474 58d8bbd4980a7afe33e8431c532dd0e63b544b9d 2404359ca14e8c6d1e8b8cb65af3d16187501393 f99f4f1e9ece2dacb473e16bc563d7b4176d38db" ;;
        apps/web/src/shared/layout/LiveShell.tsx) fe01_blobs="0517b0ec1986f77a5a5f0f9dda2768f14be62451" ;;
        apps/web/src/shared/layout/RoleWorkspace.tsx) fe01_blobs="93f2a5f8e84410024b5f28ab137bd97845ce59be" ;;
        apps/web/src/shared/theme/styles.css) fe01_blobs="9fa6b8dac11b514b845ae7e4dc9f0b7efa460573 7f4fde3197e3dd55471c189a3d5aaa43acf748eb 0f3735ab816652b6aa7cfeb9c12b9d4032581b2d 927ed2807c6a1d7b3a1f1c5a1f18b07b4d84ca1d b2ed37e945afe0486d9db6ae9869416ac5dd5fd8" ;;
        apps/web/src/shared/ui/Icon.tsx) fe01_blobs="93edaf4a4854f5e9aba7fe1fac1a103cc688eab9" ;;
        apps/web/src/shared/ui/Primitives.tsx) fe01_blobs="395989aa51795d1781086e9c19e377f272431c41" ;;
        apps/web/src/test/activityAuditFixtures.ts) fe01_blobs="6c582bb49de78a5aa5e6aa5352e44e707237f83c" ;;
        apps/web/src/test/aiUsageFixtures.ts) fe01_blobs="23524326cd090ba6ee314d63f0df87838ab5a7ab" ;;
        apps/web/src/test/conversationLibraryFixtures.ts) fe01_blobs="1445bf39955277c4586bb0a8767726a4569474aa" ;;
        apps/web/src/test/documentVersionsFixtures.ts) fe01_blobs="4d7592ceae5cc1f48a02b2fecec36e90fc04b17b" ;;
        apps/web/src/test/evaluationFixtures.ts) fe01_blobs="102a98601285375e7100e79092635c994afa9370" ;;
        apps/web/src/test/personalFixtures.ts) fe01_blobs="217fa0ffefeefea01162aa6b02e5ea3b51e1ea7a" ;;
        apps/web/src/test/workspaceFixtures.ts) fe01_blobs="587c13bf5908f503c20d2f28c2ee9363c1b17005 bf2ca3196eea91af836aeabc7f1b780e0676b757" ;;
        apps/web/src/vite-env.d.ts) fe01_blobs="be4fdfebf5be838e71d5448974c2b9d4ad58a52d 68a6ec9c60501777f7cd1e647f1799f47b25f095 3884ccb8b910b421b265e0178c8e9b550c639554 0a549bd6d9204bc3cf38aeed796b8627b4417b33 759d3b228f7e6fd496c5229ef7fc0763890e0879 f6ee317d1dfa1e3597047ac042e51760dac8e28b 5aa8b410916fe6ac099a1f3f3d34b03300e9de22 361d4c0c62b482742c2d6834c175a6044a4064e1 44dff5124074b2b129f1c2f9b64731dc40c13e90" ;;
        apps/web/test/gateway-deployment.test.mjs) fe01_blobs="05c6a9c6b3263083fc8b789aa0631a0bd5f2b959 b5856b2ad5c705b94f7218a5b3d351c722864c18 59e10a7d6daf9f11465dea187b59cf376b0ea021 5d4fd4fa15f216eaa27aabd220098a52e6e79cff 1a2ad7f90208d4dca28dc3e3e9b36b84194813d2 1174158f590232249a3a0d24bd1001596bfba42c b6b749ed71cf19ef22f05479ae6da67e9ffba1cd d70ff565bc7451dc24c9df666037d35fe90cf98c" ;;
      esac
      fe01_staged="$(git ls-files --stage -- "$file" 2>/dev/null)"; fe01_ok=0
      for fe01_blob in $fe01_blobs; do
        if [[ "$fe01_staged" == "100644 $fe01_blob 0"$'\t'"$file" ]]; then fe01_ok=1; fi
      done
      if [[ "$fe01_ok" != 1 ]] || ! git diff --quiet -- "$file"; then
        echo "Unreviewed frontend content: $file"; exit 1
      fi ;;
    # SEC01 files require exact reviewed regular-file blobs in the index and working tree.
    apps/web/package.json|apps/web/package-lock.json|services/tenant-service/package.json|services/tenant-service/services/tenant.service.ts|services/tenant-service/test/public-tenant-course.integration.test.ts)
      case "$file" in
        apps/web/package.json) sec01_blob=7ce1f4038524f6ac8cb81c1eb596dfd0ed40b5fc ;;
        apps/web/package-lock.json) sec01_blob=041df68de6c76e41199c4b7c663d3bf7525eeb91 ;;
        services/tenant-service/package.json) sec01_blob=48ef2fb29554d5d62dc64fe09c9ed3bfd33250f8 ;;
        services/tenant-service/services/tenant.service.ts) sec01_blob=060e5d6e1407729c766c1e6b06653afc1b4a6f8b ;;
        services/tenant-service/test/public-tenant-course.integration.test.ts) sec01_blob=80725a2b677d4d8b5016d28954de9af33610066c ;;
      esac
      if [[ "$(git ls-files --stage -- "$file" 2>/dev/null)" != "100644 $sec01_blob 0"$'\t'"$file" ]] ||
         ! git diff --quiet -- "$file"; then
        echo "Unreviewed SEC01 content: $file"; exit 1
      fi ;;
    # Reranker variant B (ADR-0002) retrieval-service files require exact reviewed regular-file blobs in the index and working tree.
    services/retrieval-service/.env.example|services/retrieval-service/app/core/config.py|services/retrieval-service/app/observability/metrics.py|services/retrieval-service/app/retrieval/reranker.py|services/retrieval-service/evaluation/README.md|services/retrieval-service/evaluation/reranking/__init__.py|services/retrieval-service/evaluation/reranking/ab.py|services/retrieval-service/evaluation/reranking/cli.py|services/retrieval-service/evaluation/reranking/score_pairs.py|services/retrieval-service/tests/evaluation/test_score_pairs.py|services/retrieval-service/pyproject.toml|services/retrieval-service/tests/evaluation/test_reranking_ab.py|services/retrieval-service/tests/unit/test_reranker.py|services/retrieval-service/uv.lock)
      case "$file" in
        services/retrieval-service/.env.example) rrb_blob=ecba32d4735d8027c55139b69921589826762ea8 ;;
        services/retrieval-service/app/core/config.py) rrb_blob=8f8f73df511f8c21f8527ab3e352963585c34b40 ;;
        services/retrieval-service/app/observability/metrics.py) rrb_blob=cb9e043b9d3658a30058b8c89ffe5714500e4b4f ;;
        services/retrieval-service/app/retrieval/reranker.py) rrb_blob=c0c8bb48d770cb4d11fc13bb698bc2b4fd7232cb ;;
        services/retrieval-service/evaluation/README.md) rrb_blob=6b441344c6df1b2c1756c52b7a60969d05401bde ;;
        services/retrieval-service/evaluation/reranking/__init__.py) rrb_blob=f00074fb287c2505b985ed6781c98acf33640265 ;;
        services/retrieval-service/evaluation/reranking/ab.py) rrb_blob=42d7a7009b23a80242f3bcbfa7e0d4210e0a7e76 ;;
        services/retrieval-service/evaluation/reranking/cli.py) rrb_blob=d77f594845937ef68251738d81a6cc70181071b3 ;;
        services/retrieval-service/evaluation/reranking/score_pairs.py) rrb_blob=00cedcc52676cf8bc09e374fe9d0c89c6d5be272 ;;
        services/retrieval-service/tests/evaluation/test_score_pairs.py) rrb_blob=5c1f70a28fbde4f50dc485cef577b6131533578c ;;
        services/retrieval-service/pyproject.toml) rrb_blob=81d84a2d981792c59d4b42db7506f150ae942b14 ;;
        services/retrieval-service/tests/evaluation/test_reranking_ab.py) rrb_blob=d4e273404b015b84d0120a97b272d564a433f837 ;;
        services/retrieval-service/tests/unit/test_reranker.py) rrb_blob=d7ae6f655a43aa0fbb550af4432c6848e7def7e0 ;;
        services/retrieval-service/uv.lock) rrb_blob=27b755ce7db498f01ddeaf4b64f0a9ebdae6631b ;;
      esac
      if [[ "$(git ls-files --stage -- "$file" 2>/dev/null)" != "100644 $rrb_blob 0"$'\t'"$file" ]] ||
         ! git diff --quiet -- "$file"; then
        echo "Unreviewed reranker variant B content: $file"; exit 1
      fi ;;
    # D08 phase 1 citation retry files require exact reviewed regular-file blobs in the index and working tree.
    services/chat-service/app/evaluation/datasets/synthetic-chat-v0.1/hard_cases.jsonl|services/chat-service/app/evaluation/datasets/synthetic-chat-v0.1/manifest.json|services/chat-service/app/evaluation/docs/dataset_card.md|services/chat-service/tests/unit/test_citation_retry.py|services/chat-service/tests/unit/test_refusal_without_citation.py)
      case "$file" in
        services/chat-service/app/evaluation/datasets/synthetic-chat-v0.1/hard_cases.jsonl) d08_blob=962f66ca0c5f335d7985e75e69ef175ff299953a ;;
        services/chat-service/app/evaluation/datasets/synthetic-chat-v0.1/manifest.json) d08_blob=37dd91c83eeb2e4233e341f9813a5cbf586b24b4 ;;
        services/chat-service/app/evaluation/docs/dataset_card.md) d08_blob=8e595c4c91b8eaba1b6a731aa6444a2e38b12499 ;;
        services/chat-service/tests/unit/test_citation_retry.py) d08_blob=ce326e3077b46f455866e0e85d0055f83ecda977 ;;
        services/chat-service/tests/unit/test_refusal_without_citation.py) d08_blob=09e42dba353685301f3304c25040a3b0357d237a ;;
      esac
      if [[ "$(git ls-files --stage -- "$file" 2>/dev/null)" != "100644 $d08_blob 0"$'\t'"$file" ]] ||
         ! git diff --quiet -- "$file"; then
        echo "Unreviewed D08 phase 1 content: $file"; exit 1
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
    # Chat consumer of Tenant quota v1 files require exact reviewed regular-file blobs in the index and working tree.
    services/chat-service/app/integrations/tenant_authorization/errors.py|services/chat-service/tests/unit/test_tenant_quota_consume.py)
      case "$file" in
        services/chat-service/app/integrations/tenant_authorization/errors.py) tq_blob=80b1639f6b8364fdd6f6e1795d7a533e6df14fe8 ;;
        services/chat-service/tests/unit/test_tenant_quota_consume.py) tq_blob=091d0b8d4357778a77322142d5c4c6bd6da85579 ;;
      esac
      if [[ "$(git ls-files --stage -- "$file" 2>/dev/null)" != "100644 $tq_blob 0"$'\t'"$file" ]] ||
         ! git diff --quiet -- "$file"; then
        echo "Unreviewed chat tenant quota content: $file"; exit 1
      fi ;;
    # Chat v1 system prompt placeholder fix files require exact reviewed regular-file blobs in the index and working tree.
    services/chat-service/app/ai/prompts/versions/v1/system.md|services/chat-service/tests/unit/test_rag_answer_provenance.py)
      case "$file" in
        services/chat-service/app/ai/prompts/versions/v1/system.md) sp_blob=6e26601732b99b71a7a8a6ed0508b67dea280c12 ;;
        services/chat-service/tests/unit/test_rag_answer_provenance.py) sp_blob=a247058586439317b2e25f77ce4262f4ee64de60 ;;
      esac
      if [[ "$(git ls-files --stage -- "$file" 2>/dev/null)" != "100644 $sp_blob 0"$'\t'"$file" ]] ||
         ! git diff --quiet -- "$file"; then
        echo "Unreviewed chat system prompt content: $file"; exit 1
      fi ;;
    # Chat conversation files require exact reviewed regular-file blobs in the index and working tree.
    services/chat-service/tests/unit/test_llm_invalid_response_retry.py|services/chat-service/app/ai/conversational.py|services/chat-service/app/ai/prompts/versions/v1/chat.md|services/chat-service/app/ai/follow_up.py|services/chat-service/app/ai/prompts/versions/v1/rewrite.md|services/chat-service/tests/unit/test_follow_up.py|services/chat-service/tests/integration/test_follow_up.py|services/chat-service/app/ai/llm/fallback.py|services/chat-service/tests/unit/test_llm_fallback.py|services/chat-service/tests/unit/test_conversational.py|test/chat-contract.test.js)
      case "$file" in
        services/chat-service/tests/unit/test_llm_invalid_response_retry.py) conv_blob=be510646dccee951b156beefdfcfa18e7aedb2c7 ;;
        services/chat-service/app/ai/conversational.py) conv_blob=a6af019eb610e10392cbce2cf0f3b7757a9d3002 ;;
        services/chat-service/app/ai/prompts/versions/v1/chat.md) conv_blob=2fb34dc82426236bd7639e0b28afdf0ccb6fb62e ;;
        services/chat-service/tests/unit/test_conversational.py) conv_blob=5e1870c6a31d4a90aedb786acfe7a6f0517e573c ;;
        services/chat-service/app/ai/follow_up.py) conv_blob=6d155196c2a3d7395d18e2668fc4399a2c687755 ;;
        services/chat-service/app/ai/prompts/versions/v1/rewrite.md) conv_blob=ef18eaaa91337185bedb140ea48c402b130ef00d ;;
        services/chat-service/tests/unit/test_follow_up.py) conv_blob=36dfe0e806bdee6bf5fdc88755d30d06b7cc02b7 ;;
        services/chat-service/tests/integration/test_follow_up.py) conv_blob=31ed01f3cd38ed76096b6bd7db2d51a6fc742731 ;;
        services/chat-service/app/ai/llm/fallback.py) conv_blob=ebfe3fdcfdbc593296b5c9b188f93c6c06e54a27 ;;
        services/chat-service/tests/unit/test_llm_fallback.py) conv_blob=8feb648eb0f98dde5da01958f617c1b79dd5869a ;;
        test/chat-contract.test.js) conv_blob=2a75d20923500aafde6c8c3ec018a6f98b0d4a50 ;;
      esac
      if [[ "$(git ls-files --stage -- "$file" 2>/dev/null)" != "100644 $conv_blob 0"$'\t'"$file" ]] ||
         ! git diff --quiet -- "$file"; then
        echo "Unreviewed chat conversation content: $file"; exit 1
      fi ;;
    # The Chat DBML requires its exact reviewed regular-file blob in the index and working tree.
    services/chat-service/database/schema.dbml)
      if [[ "$(git ls-files --stage -- "$file" 2>/dev/null)" != "100644 37128276657674b9c2cfc3956ff5c192a83377da 0"$'\t'"$file" ]] ||
         ! git diff --quiet -- "$file"; then
        echo "Unreviewed chat DBML content: $file"; exit 1
      fi ;;
    # Exact reviewed D04 blobs remain valid after squash or rebase.
    .github/workflows/document-chunking.yml|services/document-service/pom.xml|services/document-service/src/main/java/com/linh/document/configuration/ChunkingServiceConfiguration.java|services/document-service/src/main/java/com/linh/document/services/chunking/ChunkSource.java|services/document-service/src/main/java/com/linh/document/services/chunking/ChunkTokenizer.java|services/document-service/src/main/java/com/linh/document/services/chunking/ChunkingConfiguration.java|services/document-service/src/main/java/com/linh/document/services/chunking/ChunkingService.java|services/document-service/src/main/java/com/linh/document/services/chunking/Cl100kTokenizer.java|services/document-service/src/main/java/com/linh/document/services/chunking/DocumentChunk.java|services/document-service/src/test/java/com/linh/document/configuration/ChunkingServiceConfigurationTest.java|services/document-service/src/test/java/com/linh/document/services/chunking/ChunkingServiceConfigurationTest.java|services/document-service/src/test/java/com/linh/document/services/chunking/ChunkingServiceTest.java|services/document-service/src/test/java/com/linh/document/services/chunking/TokenizerGoldenTest.java|services/document-service/src/test/resources/chunking/cl100k-golden.json|services/document-service/src/test/resources/chunking/generate_golden.py)
      case "$file" in
        .github/workflows/document-chunking.yml) d04_blob=21f60d750d2707a299e2bc050d968f6750695edd ;;
        services/document-service/pom.xml) d04_blob=ff7854e19de0319119d55c3e57c4da876f693803 ;;
        services/document-service/src/main/java/com/linh/document/configuration/ChunkingServiceConfiguration.java) d04_blob=712b58b0f3f5f6f7a8abbf8bc00250e126a4786e ;;
        services/document-service/src/main/java/com/linh/document/services/chunking/ChunkSource.java) d04_blob=4b83d9790dd541ce9790fa6f43de96adcffef768 ;;
        services/document-service/src/main/java/com/linh/document/services/chunking/ChunkTokenizer.java) d04_blob=388f5541e061137fe46b4f161e5f10e6d5152c0a ;;
        services/document-service/src/main/java/com/linh/document/services/chunking/ChunkingConfiguration.java) d04_blob=0d9ad7c57fe4fdaa683b1e58ee460dcdc5b4d94c ;;
        services/document-service/src/main/java/com/linh/document/services/chunking/ChunkingService.java) d04_blob=9852197f573afc3c2c178db8dc9315273d56b49f ;;
        services/document-service/src/main/java/com/linh/document/services/chunking/Cl100kTokenizer.java) d04_blob=a917da39707384deed878a384c81ee144290fccd ;;
        services/document-service/src/main/java/com/linh/document/services/chunking/DocumentChunk.java) d04_blob=25ba30d6e760a0dceccee65259f38e9b0252b288 ;;
        services/document-service/src/test/java/com/linh/document/configuration/ChunkingServiceConfigurationTest.java) d04_blob=cd24d419a05a42617ed750404b9e482bcd11d4e7 ;;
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
    .github/scripts/verify-ci-candidate.mjs|.github/workflows/ci-required.yml|.github/workflows/document-r1.yml|.github/workflows/frontend.yml|contracts/examples/document-versions.v1.json|contracts/openapi/document-versions.v1.yaml|infrastructure/sandbox/.env.example|infrastructure/sandbox/compose.yaml|infrastructure/sandbox/runtime-credentials.mjs|infrastructure/sandbox/verify-mongo.mjs|services/document-service/src/main/java/com/linh/document/configuration/DocumentVersionConfiguration.java|services/document-service/src/main/java/com/linh/document/controller/DocumentVersionCleanupController.java|services/document-service/src/main/java/com/linh/document/controller/DocumentVersionController.java|services/document-service/src/main/java/com/linh/document/services/authorization/DocumentVersionAuthorization.java|services/document-service/src/main/java/com/linh/document/services/business/DocumentVersionCleanup.java|services/document-service/src/main/java/com/linh/document/services/business/DocumentVersionService.java|services/document-service/src/test/java/com/linh/document/controller/DocumentVersionHttpTest.java|services/document-service/src/test/java/com/linh/document/services/business/DocumentVersionMongoTest.java|test/sandbox-config.test.js|test/ci-candidate.test.js) ;;
    services/document-service/src/main/java/com/linh/document/services/business/DocumentVersionPublication.java) ;;
    .github/scripts/verify-ci-candidate.mjs|.github/workflows/ci-required.yml|.github/workflows/document-r1.yml|.github/workflows/frontend.yml|contracts/examples/ai-usage.v1.json|contracts/openapi/ai-usage.v1.yaml|infrastructure/sandbox/.env.example|infrastructure/sandbox/compose.yaml|infrastructure/sandbox/runtime-credentials.mjs|infrastructure/sandbox/verify-mongo.mjs|services/chat-service/app/api/controllers/ai_usage_controller.py|services/chat-service/app/services/ai_usage_report.py|services/chat-service/app/services/ai_usage_scope.py|services/chat-service/scripts/ai_usage_migrate.py|services/chat-service/tests/contract/test_ai_usage_contract.py|services/chat-service/tests/integration/test_ai_usage_report.py|services/tenant-service/services/ai-usage-quota.service.ts|test/sandbox-config.test.js|test/ci-candidate.test.js) ;;
    .github/scripts/verify-ci-candidate.mjs|.github/workflows/ci-required.yml|.github/workflows/document-r1.yml|.github/workflows/frontend.yml|contracts/examples/notifications.v1.json|contracts/openapi/notifications.v1.yaml|infrastructure/sandbox/.env.example|infrastructure/sandbox/compose.yaml|infrastructure/sandbox/runtime-credentials.mjs|infrastructure/sandbox/verify-mongo.mjs|scripts/notification-migrate.mjs|services/document-service/src/main/java/com/linh/document/controller/NotificationOutboxController.java|services/document-service/src/main/java/com/linh/document/services/business/NotificationOutbox.java|services/notification-service/.env.example|services/notification-service/README.md|services/notification-service/compose.yaml|services/notification-service/database/schema.dbml|services/notification-service/dto/request/notification.request.ts|services/notification-service/helpers/notification-http.helper.ts|services/notification-service/index.ts|services/notification-service/package.json|services/notification-service/repositories/notification.repository.ts|services/notification-service/routes/notification.route.ts|services/notification-service/services/notification.service.ts|services/tenant-service/helpers/notification-outbox.helper.ts|services/tenant-service/models/tenant-invitation.model.ts|services/tenant-service/routes/notification.route.ts|services/tenant-service/services/membership.service.ts|test/notifications-config.test.js|test/notifications.integration.ts|test/sandbox-config.test.js|test/ci-candidate.test.js) ;;
    .github/scripts/verify-ci-candidate.mjs|.github/workflows/ci-required.yml|.github/workflows/document-r1.yml|.github/workflows/frontend.yml|contracts/examples/conversation-library.v1.json|contracts/openapi/conversation-library.v1.yaml|infrastructure/sandbox/.env.example|infrastructure/sandbox/compose.yaml|infrastructure/sandbox/runtime-credentials.mjs|infrastructure/sandbox/verify-mongo.mjs|services/chat-service/app/api/controllers/conversation_library_controller.py|services/chat-service/app/schemas/conversation_library.py|services/chat-service/app/services/conversation_library.py|services/chat-service/scripts/conversation_library_migrate.py|services/chat-service/tests/contract/test_conversation_library.py|services/chat-service/tests/integration/test_conversation_library.py|test/sandbox-config.test.js|test/ci-candidate.test.js) ;;
    .github/scripts/verify-ci-candidate.mjs|.github/workflows/ci-required.yml|.github/workflows/document-r1.yml|.github/workflows/frontend.yml|contracts/examples/activity-audit.v1.json|contracts/openapi/activity-audit.v1.yaml|infrastructure/sandbox/.env.example|infrastructure/sandbox/compose.yaml|infrastructure/sandbox/runtime-credentials.mjs|infrastructure/sandbox/verify-mongo.mjs|scripts/activity-audit-migrate.mjs|services/tenant-service/configs/activity.config.ts|services/tenant-service/controllers/admin/tenant.controller.ts|services/tenant-service/dto/request/activity.request.ts|services/tenant-service/helpers/tenant.helper.ts|services/tenant-service/models/tenant-audit.model.ts|services/tenant-service/routes/activity.route.ts|services/tenant-service/services/activity.service.ts|services/tenant-service/services/course.service.ts|services/tenant-service/services/membership.service.ts|services/tenant-service/test/activity.test.ts|test/sandbox-config.test.js|test/ci-candidate.test.js) ;;
    .github/scripts/verify-ci-candidate.mjs|.github/workflows/ci-required.yml|.github/workflows/document-r1.yml|.github/workflows/frontend.yml|contracts/examples/storage-quota.v1.json|contracts/openapi/storage-quota.v1.yaml|infrastructure/sandbox/.env.example|infrastructure/sandbox/compose.yaml|infrastructure/sandbox/runtime-credentials.mjs|infrastructure/sandbox/verify-mongo.mjs|scripts/storage-quota-migrate.mjs|services/document-service/src/main/java/com/linh/document/configuration/StorageQuotaCors.java|services/document-service/src/main/java/com/linh/document/controller/StorageQuotaController.java|services/document-service/src/main/java/com/linh/document/services/business/impl/UploadServiceImpl.java|services/document-service/src/test/java/com/linh/document/controller/StorageQuotaHttpTest.java|services/document-service/src/test/java/com/linh/document/services/business/impl/UploadServiceImplTest.java|services/document-service/src/test/java/com/linh/document/services/storage/StorageQuotaMongoTest.java|services/tenant-service/routes/storage.route.ts|test/sandbox-config.test.js|test/storage-quota-migration.test.js|test/ci-candidate.test.js) ;;
    test/gateway-chat-config.test.js|test/gateway-chat-route-probe.mjs|test/gateway-chat.e2e.mjs) ;;
    contracts/examples/tenant-chat-quota.v1.json|scripts/tenant-chat-quota-migrate.mjs|services/tenant-service/helpers/quota-index.helper.ts|services/tenant-service/helpers/quota-migration.helper.ts|services/tenant-service/models/quota-usage.model.ts|services/tenant-service/services/quota.service.ts|services/tenant-service/test/internal.integration.test.ts) ;;
    # Reviewed Tenant quota policy paths; protected blob cases remain above.
    services/tenant-service/helpers/error.helper.ts|services/tenant-service/models/tenant.model.ts|services/tenant-service/validates/admin/tenant.validate.ts|services/tenant-service/configs/quota-policy.config.ts|services/tenant-service/helpers/chat-quota-history.helper.ts|services/tenant-service/helpers/quota-period.helper.ts|services/tenant-service/test/quota-policy.integration.test.ts) ;;
  *) if ! node .github/scripts/check-approved-d03-scope.mjs "$file"; then
       echo "Outside dependency scope: $file"; exit 1
     fi ;;
  esac
done
