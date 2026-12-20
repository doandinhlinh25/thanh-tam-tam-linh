import { lazy, Suspense, useEffect, useLayoutEffect, useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useAuthSession } from "../../auth/model/AuthSessionProvider";
import { RetryAction } from "../../auth/components/RetryAction";
import { EmptyState, Pagination, SelectField } from "../../../shared/ui/Primitives";
import { NotFoundPage } from "../../../shared/ui/NotFoundPage";
import { workspaceApi } from "../api/workspaceApi";
import type { DocumentReference, Scope, TenantSummary } from "../api/workspaceApi.types";
import { readOptions, workspaceKey } from "../model/readQueries";
import { ReadError } from "../components/ReadError";
import { LiveOverviewPage } from "../../admin/pages/LiveOverviewPage";
import { LiveDocumentsPage } from "../../documents/pages/LiveDocumentsPage";
import { StorageQuotaCard } from "../../storage/components/StorageQuotaCard";
import { NotificationBell } from "../../notifications/components/NotificationBell";
import type { LibraryMemory } from "../../personalDocuments/model/library";
import {
  activityAuditEnabled,
  activityAuditPath,
  aiUsageEnabled,
  aiUsagePath,
  conversationLibraryEnabled,
  conversationLibraryPath,
  personalEnabled,
  personalPath,
  workspaceEnabled,
} from "../config/workspaceConfig";
import { evaluationManagementEnabled } from "../../evaluation/config/evaluationConfig";
import { routes } from "../../../app/routes";

const PersonalDocumentsPage = lazy(() => import("../../personalDocuments/pages/PersonalDocumentsPage"));
const AiUsagePage = lazy(() => import("../../aiUsage/pages/AiUsagePage"));
const ActivityAuditPage = lazy(() => import("../../activityAudit/pages/ActivityAuditPage"));
const ConversationLibraryPage = lazy(() => import("../../conversationLibrary/pages/ConversationLibraryPage"));

export function WorkspacePage() {
  const { state, session } = useAuthSession();
  const { pathname } = useLocation();
  const personal = pathname === personalPath;
  const aiUsage = pathname === aiUsagePath;
  const activity = pathname === activityAuditPath;
  const conversations = pathname === conversationLibraryPath;
  const [memory, remember] = useState<LibraryMemory>();
  useLayoutEffect(() => {
    // Revalidation temporarily unmounts protected pages. Never carry a draft across owners or routes.
    if (!personal || (state.phase !== "checking" && state.account?.id !== memory?.userId)) remember(undefined);
  }, [personal, state.phase, state.account?.id, memory]);
  if (personal ? !personalEnabled() : aiUsage ? !aiUsageEnabled() : activity ? !activityAuditEnabled() : conversations ? !conversationLibraryEnabled() : !workspaceEnabled()) {
    return (
      <main className="real-auth-page">
        <section className="real-auth-card">
          <h1>{aiUsage ? "Báo cáo tiêu thụ AI" : activity ? "Nhật ký hoạt động" : "Không gian tài liệu"}</h1>
          <p>{personal ? "Thư viện cá nhân chưa được bật." : aiUsage ? "Báo cáo tiêu thụ AI chưa được bật." : activity ? "Nhật ký hoạt động chưa được bật." : conversations ? "Thư viện hội thoại chưa được bật." : "Chức năng tài liệu chưa được bật."}</p>
          <Link to="/account">Về tài khoản</Link>
        </section>
      </main>
    );
  }
  if (["anonymous", "unavailable", "mfa", "factor-pending", "login-pending"].includes(state.phase)) return <Navigate to="/login" replace />;
  if (state.phase === "error") return <main className="real-auth-page"><section className="real-auth-card"><p role="alert">{state.message}</p><RetryAction retryAt={state.retryAt} onRetry={session.refresh}>Thử lại</RetryAction></section></main>;
  if (state.phase !== "authenticated" || !state.account) return <main className="real-auth-page"><p role="status">{state.phase === "logout-pending" ? "Đang đăng xuất…" : "Đang kiểm tra phiên…"}</p></main>;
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
  const personal = pathname === personalPath;
  const aiUsage = pathname === aiUsagePath;
  const activity = pathname === activityAuditPath;
  const conversations = pathname === conversationLibraryPath;
  const [page, setPage] = useState(memory?.tenantPage ?? 1), [tenantId, setTenantId] = useState(memory?.tenantId ?? "");
  const [notice, setNotice] = useState("");
  function select(id: string) {
    remember(undefined);
    setNotice("");
    setTenantId(id);
  }
  const tenants = useQuery({ ...readOptions, queryKey: ["workspace", userId, "tenants", page], queryFn: ({ signal }) => workspaceApi.tenants(page, signal) });
  const tenant = tenants.data?.tenants.find(item => item.id === tenantId);
  useLayoutEffect(() => {
    if (tenants.isSuccess && tenantId && !tenant) { setTenantId(""); remember(undefined); }
  }, [tenantId, tenant, tenants.isSuccess, remember]);
  return <div className="live-workspace">
    <a className="skip-link" href="#live-main">Đến nội dung chính</a>
    <header className="live-header"><Link className="real-auth-brand" to="/account">Minh Tâm</Link><span>{name}</span><NotificationBell userId={userId} /><Link to="/account">Tài khoản</Link><RetryAction retryAt={state.retryAt} onRetry={session.logout}>Đăng xuất</RetryAction></header>
    <main id="live-main" className="live-main">
      {state.message && <p role="alert">{state.message}</p>}
      <section className="panel live-scope" aria-label="Chọn tổ chức">
        <label htmlFor="live-tenant">Tổ chức</label>
        {tenants.isError ? <ReadError error={tenants.error} onRetry={() => void tenants.refetch()} /> : tenants.isPending ? <p role="status">Đang tải tổ chức…</p> : <>
          {tenants.data.tenants.length === 0 ? <EmptyState title="Chưa có tổ chức" description="Tài khoản chưa có tổ chức khả dụng trong trang này." /> : <SelectField id="live-tenant" value={tenantId} onChange={event => select(event.target.value)}><option value="">Chọn tổ chức</option>{tenants.data.tenants.map(item => <option key={item.id} value={item.id}>{item.code} · {item.name}</option>)}</SelectField>}
          {tenants.data.pagination.totalPages > 1 && <Pagination page={page} pageSize={tenants.data.pagination.limit} total={tenants.data.pagination.total} onPageChange={next => { select(""); setPage(next); }} />}
        </>}
      </section>
      {notice && <p role="alert">{notice}</p>}
      {tenant && tenants.isSuccess ? <TenantWorkspace key={tenant.id} tenant={tenant} userId={userId} page={page}
        memory={memory} remember={remember} onDenied={message => { select(""); setNotice(message); void tenants.refetch(); }} />
        : tenants.data?.tenants.length ? <p className="muted-copy">{personal ? "Chọn tổ chức để mở thư viện cá nhân." : aiUsage ? "Chọn tổ chức để xem báo cáo tiêu thụ AI." : activity ? "Chọn tổ chức để xem nhật ký hoạt động." : conversations ? "Chọn tổ chức để mở lịch sử hội thoại." : "Chọn tổ chức để xem tài liệu và báo cáo."}</p> : null}
    </main>
  </div>;
}

type TenantProps = { tenant: TenantSummary; userId: string };
function TenantWorkspace({ tenant, userId, page, memory, remember, onDenied }: TenantProps & LibraryProps & {
  page: number; onDenied: (message: string) => void;
}) {
  const { pathname } = useLocation();
  const personal = pathname === personalPath;
  const aiUsage = pathname === aiUsagePath;
  const activity = pathname === activityAuditPath;
  const conversations = pathname === conversationLibraryPath;
  const canAudit = tenant.role === "tenant_owner" || tenant.role === "tenant_admin";
  return <>
    <nav className="live-tabs" aria-label="Điều hướng không gian tài liệu">
      {workspaceEnabled() && tenant.role !== "student" && <Link to="/workspace/dashboard" aria-current={pathname === "/workspace/dashboard" ? "page" : undefined}>Tổng quan</Link>}
      {workspaceEnabled() && <Link to="/workspace/documents" aria-current={pathname === "/workspace/documents" ? "page" : undefined}>Tài liệu</Link>}
      {personalEnabled() && <Link to={personalPath} aria-current={personal ? "page" : undefined}>Tài liệu cá nhân</Link>}
      {tenant.role !== "student" && evaluationManagementEnabled() && <Link to={routes.admin.evaluation}>Đánh giá AI</Link>}
      {aiUsageEnabled() && tenant.role !== "student" && <Link to={aiUsagePath} aria-current={aiUsage ? "page" : undefined}>Báo cáo AI</Link>}
      {activityAuditEnabled() && canAudit && <Link to={activityAuditPath} aria-current={activity ? "page" : undefined}>Nhật ký hoạt động</Link>}
      {conversationLibraryEnabled() && <Link to={conversationLibraryPath} aria-current={conversations ? "page" : undefined}>Lịch sử hội thoại</Link>}
    </nav>
    {personal ? <Suspense fallback={<p role="status">Đang mở thư viện…</p>}>
      <PersonalDocumentsPage userId={userId} tenant={tenant} tenantPage={page} memory={memory} remember={remember} onDenied={onDenied} />
    </Suspense> : aiUsage ? <Suspense fallback={<p role="status">Đang mở báo cáo AI…</p>}>
      <AiUsagePage userId={userId} tenant={tenant} />
    </Suspense> : activity ? <Suspense fallback={<p role="status">Đang mở nhật ký hoạt động…</p>}>
      <ActivityAuditPage userId={userId} tenant={tenant} />
    </Suspense> : conversations ? <Suspense fallback={<p role="status">Đang mở lịch sử hội thoại…</p>}>
      <ConversationLibraryPage userId={userId} tenant={tenant} />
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
  if (pathname === "/workspace" || pathname === "/workspace/") return <Navigate to={dashboard ? "/workspace/dashboard" : "/workspace/documents"} replace />;
  const known = overview || pathname === "/workspace/documents";
  return <>
    <section className="panel live-scope" aria-label="Chọn môn học">
      <label htmlFor="live-course">Môn học</label>
      {courses.isError ? <ReadError error={courses.error} onRetry={() => void courses.refetch()} /> : courses.isPending ? <p role="status">Đang tải môn học…</p> : <>
        <SelectField id="live-course" value={courseId} onChange={event => { setSelected(null); setCourseId(event.target.value); }}><option value="">Tất cả môn học được phép</option>{courses.data.courses.map(course => <option key={course.id} value={course.id}>{course.code} · {course.name}</option>)}</SelectField>
        {courses.data.pagination.totalPages > 1 && <Pagination page={coursePage} pageSize={courses.data.pagination.limit} total={courses.data.pagination.total} onPageChange={next => { setSelected(null); setCourseId(""); setCoursePage(next); }} />}
      </>}
    </section>
    {known && (overview ? dashboard : true) && (
      <StorageQuotaCard userId={userId} tenantId={tenant.id} tenantRole={tenant.role} variant={overview ? "full" : "compact"} />
    )}
    {!known ? <NotFoundPage /> : !courses.isError && courses.isSuccess && <div key={courseId || "all"}>
      {overview ? dashboard ? <LiveOverviewPage scope={scope} onOpen={document => { setSelected(document); navigate("/workspace/documents"); }} /> : <p role="alert">Bạn không có quyền xem báo cáo tổng quan.</p>
        : <LiveDocumentsPage scope={scope} courses={courses.data.courses} canUpload={dashboard} canManage={dashboard} selected={selected} onSelect={setSelected} />}
    </div>}
  </>;
}
