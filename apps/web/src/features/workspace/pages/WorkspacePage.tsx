import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useState } from "react";
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useAuthSession } from "../../auth/model/AuthSessionProvider";
import { RetryAction } from "../../auth/components/RetryAction";
import { EmptyState, LoadingSkeleton, Pagination, SelectField } from "../../../shared/ui/Primitives";
import { NotFoundPage } from "../../../shared/ui/NotFoundPage";
import { workspaceApi } from "../api/workspaceApi";
import type { DocumentReference, Scope, TenantSummary } from "../api/workspaceApi.types";
import { readOptions, workspaceKey } from "../model/readQueries";
import { ReadError } from "../components/ReadError";
import { LiveOverviewPage } from "../../admin/pages/LiveOverviewPage";
import { LiveDocumentsPage } from "../../documents/pages/LiveDocumentsPage";
import { StorageQuotaCard } from "../../storage/components/StorageQuotaCard";
import { LiveShell } from "../../../shared/layout/LiveShell";
import type { LibraryMemory } from "../../personalDocuments/model/library";
import {
  activityAuditEnabled,
  activityAuditPath,
  aiUsageEnabled,
  aiUsagePath,
  conversationLibraryEnabled,
  conversationLibraryPath,
  courseChatEnabled,
  courseChatPath,
  personalEnabled,
  coursesPath,
  membersPath,
  organizationPath,
  platformPath,
  tenantManagementEnabled,
  personalPath,
  workspaceEnabled,
} from "../config/workspaceConfig";
import {
  pathWithTenant,
  tenantFromSearchParams,
  useClearTenantOnAccountChange,
  useSyncTenantParam,
} from "../model/tenantScope";

const PersonalDocumentsPage = lazy(() => import("../../personalDocuments/pages/PersonalDocumentsPage"));
const AiUsagePage = lazy(() => import("../../aiUsage/pages/AiUsagePage"));
const ActivityAuditPage = lazy(() => import("../../activityAudit/pages/ActivityAuditPage"));
const ConversationLibraryPage = lazy(() => import("../../conversationLibrary/pages/ConversationLibraryPage"));
const CourseChatPage = lazy(() => import("../../courseChat/pages/CourseChatPage"));
const MembersPage = lazy(() => import("../../management/pages/MembersPage"));
const CoursesPage = lazy(() => import("../../management/pages/CoursesPage"));
const OrganizationPage = lazy(() => import("../../management/pages/OrganizationPage"));
const PlatformPage = lazy(() => import("../../management/pages/PlatformPage"));
const managementLabels: Record<string, string> = { [membersPath]: "Thành viên", [coursesPath]: "Môn học", [organizationPath]: "Tổ chức", [platformPath]: "Quản trị nền tảng" };

export function WorkspacePage() {
  const { state, session } = useAuthSession();
  const { pathname } = useLocation();
  const personal = pathname === personalPath;
  const aiUsage = pathname === aiUsagePath;
  const activity = pathname === activityAuditPath;
  const conversations = pathname === conversationLibraryPath;
  const assistant = pathname === courseChatPath;
  const [memory, remember] = useState<LibraryMemory>();
  const switchingAccount = useClearTenantOnAccountChange(state.phase === "authenticated" ? state.account?.id : undefined);
  useLayoutEffect(() => {
    // Revalidation temporarily unmounts protected pages. Never carry a draft across owners or routes.
    if (!personal || (state.phase !== "checking" && state.account?.id !== memory?.userId)) remember(undefined);
  }, [personal, state.phase, state.account?.id, memory]);
  const management = pathname in managementLabels;
  if (management ? !tenantManagementEnabled() : personal ? !personalEnabled() : aiUsage ? !aiUsageEnabled() : activity ? !activityAuditEnabled() : conversations ? !conversationLibraryEnabled() : assistant ? !courseChatEnabled() : !workspaceEnabled()) {
    return (
      <main className="real-auth-page">
        <section className="real-auth-card">
          <h1>{management ? managementLabels[pathname] : aiUsage ? "Báo cáo tiêu thụ AI" : activity ? "Nhật ký hoạt động" : assistant ? "Hỏi đáp AI" : "Không gian tài liệu"}</h1>
          <p>{management ? "Chức năng quản lý tổ chức chưa được bật." : personal ? "Thư viện cá nhân chưa được bật." : aiUsage ? "Báo cáo tiêu thụ AI chưa được bật." : activity ? "Nhật ký hoạt động chưa được bật." : conversations ? "Thư viện hội thoại chưa được bật." : assistant ? "Hỏi đáp AI chưa được bật." : "Chức năng tài liệu chưa được bật."}</p>
          <Link to="/account">Về tài khoản</Link>
        </section>
      </main>
    );
  }
  if (["anonymous", "unavailable", "mfa", "factor-pending", "login-pending"].includes(state.phase)) return <Navigate to="/login" replace />;
  if (state.phase === "error") return <main className="real-auth-page"><section className="real-auth-card"><p role="alert">{state.message}</p><RetryAction retryAt={state.retryAt} onRetry={session.refresh}>Thử lại</RetryAction></section></main>;
  if (state.phase !== "authenticated" || !state.account || switchingAccount) return <main className="real-auth-page"><p role="status">{state.phase === "logout-pending" ? "Đang đăng xuất…" : "Đang kiểm tra phiên…"}</p></main>;
  return <AuthenticatedWorkspace key={state.account.id} userId={state.account.id} name={state.account.fullName}
    memory={memory?.userId === state.account.id ? memory : undefined} remember={remember} />;
}

interface LibraryProps {
  memory?: LibraryMemory;
  remember: (memory?: LibraryMemory) => void;
}

function AuthenticatedWorkspace({ userId, name, memory, remember }: LibraryProps & { userId: string; name: string }) {
  const { state, session } = useAuthSession();
  const { pathname } = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const personal = pathname === personalPath;
  const aiUsage = pathname === aiUsagePath;
  const activity = pathname === activityAuditPath;
  const conversations = pathname === conversationLibraryPath;
  const assistant = pathname === courseChatPath;
  const [page, setPage] = useState(memory?.tenantPage ?? 1);
  const tenantId = tenantFromSearchParams(searchParams);
  const [notice, setNotice] = useState("");
  const select = useCallback((id: string, replace = false) => {
    if (id === tenantId) return;
    remember(undefined);
    setNotice("");
    setSearchParams(id ? { tenantId: id } : {}, { replace });
  }, [tenantId, remember, setSearchParams]);
  const tenants = useQuery({ ...readOptions, queryKey: ["workspace", userId, "tenants", page], queryFn: ({ signal }) => workspaceApi.tenants(page, signal) });
  const tenant = tenants.data?.tenants.find(item => item.id === tenantId);
  useSyncTenantParam(tenantId, tenant, tenants, select);
  const sectionLabel = managementLabels[pathname] ?? (personal
    ? "Tài liệu · Của tôi"
    : aiUsage
      ? "Báo cáo AI"
      : activity
        ? "Nhật ký hoạt động"
        : conversations
          ? "Lịch sử hội thoại"
          : assistant
            ? "Hỏi đáp AI"
          : pathname === "/workspace/dashboard"
            ? "Tổng quan"
            : "Tài liệu");
  const scope = <section className="live-side-scope" aria-label="Chọn tổ chức">
    <label htmlFor="live-tenant">Tổ chức</label>
    {tenants.isError ? <ReadError error={tenants.error} onRetry={() => void tenants.refetch()} /> : tenants.isPending ? <LoadingSkeleton label="Đang tải tổ chức…" lines={1} /> : tenants.data.tenants.length === 0 ? <p className="muted-copy">Không có tổ chức nào</p> : <SelectField id="live-tenant" value={tenantId} onChange={event => select(event.target.value)}><option value="" hidden>Chọn tổ chức</option>{tenants.data.tenants.map(item => <option key={item.id} value={item.id}>{tenants.data.pagination.total > 1 ? `${item.name} (${item.code})` : item.name}</option>)}</SelectField>}
    {tenants.isSuccess && tenants.data.pagination.totalPages > 1 && <Pagination page={page} pageSize={tenants.data.pagination.limit} total={tenants.data.pagination.total} onPageChange={next => { select(""); setPage(next); }} />}
  </section>;
  const platformAdmin = state.account?.platformRole === "platform_admin";
  // The platform page is about every organisation, so it does not wait for one to be selected.
  const platform = pathname === platformPath;
  return <LiveShell platformAdmin={platformAdmin} name={name} userId={userId} tenantId={tenantId} tenantName={tenant?.name} tenantRole={tenant?.role}
    sectionLabel={sectionLabel} scope={scope} retryAt={state.retryAt} onLogout={session.logout}>
    {state.message && <p role="alert">{state.message}</p>}
    {notice && <p role="alert">{notice}</p>}
    {platform ? platformAdmin ? <Suspense fallback={<LoadingSkeleton label="Đang mở quản trị nền tảng…" lines={3} />}>
      <PlatformPage userId={userId} />
    </Suspense> : <p role="alert">Bạn không có quyền mở trang này.</p>
      : tenant && tenants.isSuccess ? <TenantWorkspace key={tenant.id} tenant={tenant} userId={userId} name={name} page={page}
      memory={memory} remember={remember} onDenied={message => { select(""); setNotice(message); void tenants.refetch(); }} />
      : tenants.data?.tenants.length ? <EmptyState title="Chọn tổ chức" description={personal ? "Chọn tổ chức để mở thư viện cá nhân." : aiUsage ? "Chọn tổ chức để xem báo cáo tiêu thụ AI." : activity ? "Chọn tổ chức để xem nhật ký hoạt động." : conversations ? "Chọn tổ chức để mở lịch sử hội thoại." : assistant ? "Chọn tổ chức để bắt đầu hỏi đáp." : "Chọn tổ chức để xem tài liệu và báo cáo."} />
      : tenants.isSuccess ? <>
        <EmptyState title="Chưa có tổ chức" description="Tài khoản của bạn chưa thuộc tổ chức nào. Hãy gửi mã tài khoản ở trang Tài khoản cho quản trị viên để được thêm vào." />
        {tenantManagementEnabled() && platformAdmin && <Link to={platformPath}>Mở trang quản trị nền tảng</Link>}
      </> : null}
  </LiveShell>;
}

type TenantProps = { tenant: TenantSummary; userId: string };
function TenantWorkspace({ tenant, userId, name, page, memory, remember, onDenied }: TenantProps & LibraryProps & {
  name: string; page: number; onDenied: (message: string) => void;
}) {
  const { pathname } = useLocation();
  const personal = pathname === personalPath;
  const aiUsage = pathname === aiUsagePath;
  const activity = pathname === activityAuditPath;
  const conversations = pathname === conversationLibraryPath;
  const assistant = pathname === courseChatPath;
  if (pathname in managementLabels) {
    const role = tenant.role;
    const allowed = pathname === coursesPath ? role !== "student" : pathname === membersPath ? role === "tenant_owner" || role === "tenant_admin" : role === "tenant_owner";
    const Page = pathname === membersPath ? MembersPage : pathname === coursesPath ? CoursesPage : OrganizationPage;
    return allowed ? <Suspense fallback={<LoadingSkeleton label="Đang mở trang quản lý…" lines={3} />}>
      <Page userId={userId} userName={name} tenant={tenant} />
    </Suspense> : <p role="alert">Bạn không có quyền mở trang này.</p>;
  }
  return <>
    {personal ? <Suspense fallback={<LoadingSkeleton label="Đang mở thư viện…" lines={3} />}>
      <PersonalDocumentsPage userId={userId} tenant={tenant} tenantPage={page} memory={memory} remember={remember} onDenied={onDenied} />
    </Suspense> : aiUsage ? <Suspense fallback={<LoadingSkeleton label="Đang mở báo cáo AI…" lines={3} />}>
      <AiUsagePage userId={userId} tenant={tenant} />
    </Suspense> : activity ? <Suspense fallback={<LoadingSkeleton label="Đang mở nhật ký hoạt động…" lines={3} />}>
      <ActivityAuditPage userId={userId} tenant={tenant} />
    </Suspense> : conversations ? <Suspense fallback={<LoadingSkeleton label="Đang mở lịch sử hội thoại…" lines={3} />}>
      <ConversationLibraryPage userId={userId} tenant={tenant} />
    </Suspense> : assistant ? <Suspense fallback={<LoadingSkeleton label="Đang mở hỏi đáp…" lines={3} />}>
      <CourseChatPage userId={userId} tenant={tenant} />
    </Suspense> : <CourseWorkspace tenant={tenant} userId={userId} />}
  </>;
}

function CourseWorkspace({ tenant, userId }: TenantProps) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [coursePage, setCoursePage] = useState(1), [courseId, setCourseId] = useState("");
  const [selected, setSelected] = useState<DocumentReference | null>(null);
  const scope: Scope = { userId, tenantId: tenant.id, ...(courseId ? { courseId } : {}) };
  const courses = useQuery({ ...readOptions, queryKey: workspaceKey({ userId, tenantId: tenant.id }, "courses", coursePage), queryFn: ({ signal }) => workspaceApi.courses(tenant.id, coursePage, signal) });
  const dashboard = tenant.role !== "student";
  const overview = pathname === "/workspace/dashboard";
  useEffect(() => { if (pathname !== "/workspace/documents") setSelected(null); }, [pathname]);
  if (pathname === "/workspace" || pathname === "/workspace/") return <Navigate to={pathWithTenant(dashboard ? "/workspace/dashboard" : "/workspace/documents", tenant.id)} replace />;
  const known = overview || pathname === "/workspace/documents";
  const courseToolbar = <>
    <section className="live-toolbar" aria-label="Chọn môn học">
        <label htmlFor="live-course">Môn học</label>
        {courses.isError ? <ReadError error={courses.error} onRetry={() => void courses.refetch()} /> : courses.isPending ? <LoadingSkeleton label="Đang tải môn học…" lines={1} /> : (
          <SelectField id="live-course" value={courseId} onChange={event => { setSelected(null); setCourseId(event.target.value); }}><option value="">Tất cả môn học được phép</option>{courses.data.courses.map(course => <option key={course.id} value={course.id}>{course.code} · {course.name}</option>)}</SelectField>
        )}
        {courses.isSuccess && courses.data.pagination.totalPages > 1 && <Pagination page={coursePage} pageSize={courses.data.pagination.limit} total={courses.data.pagination.total} onPageChange={next => { setSelected(null); setCourseId(""); setCoursePage(next); }} />}
      </section>
  </>;
  return <>
    {(overview || !known || !courses.isSuccess) && courseToolbar}
    {!known ? <NotFoundPage /> : !courses.isError && courses.isSuccess && <div key={courseId || "all"}>
      {overview ? dashboard ? <LiveOverviewPage scope={scope} canManage={tenant.role === "tenant_owner" || tenant.role === "tenant_admin"} onOpen={document => { setSelected(document); navigate(pathWithTenant("/workspace/documents", tenant.id)); }} /> : <p role="alert">Bạn không có quyền xem báo cáo tổng quan.</p>
        : <LiveDocumentsPage scope={scope} courses={courses.data.courses} canUpload={dashboard} canManage={dashboard} selected={selected} onSelect={setSelected} courseFilter={courseToolbar} />}
    </div>}
    {known && (overview ? dashboard : true) && (
      <StorageQuotaCard userId={userId} tenantId={tenant.id} tenantRole={tenant.role} variant={overview ? "full" : "compact"} />
    )}
  </>;
}
