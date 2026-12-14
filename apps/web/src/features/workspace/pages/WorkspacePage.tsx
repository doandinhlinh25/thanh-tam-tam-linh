import { useEffect, useState } from "react";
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
import { ReviewPage } from "../../feedback/pages/ReviewPage";
import { StudentFeedbackPage } from "../../feedback/pages/StudentFeedbackPage";
import { feedbackEnabled, workspaceEnabled } from "../config/workspaceConfig";

export function WorkspacePage() {
  const { state, session } = useAuthSession();
  if (!workspaceEnabled()) return <main className="real-auth-page"><section className="real-auth-card"><h1>Không gian tài liệu</h1><p>Chức năng tài liệu chưa được bật.</p><Link to="/account">Về tài khoản</Link></section></main>;
  if (["anonymous", "unavailable", "mfa", "factor-pending", "login-pending"].includes(state.phase)) return <Navigate to="/login" replace />;
  if (state.phase === "error") return <main className="real-auth-page"><section className="real-auth-card"><p role="alert">{state.message}</p><RetryAction retryAt={state.retryAt} onRetry={session.refresh}>Thử lại</RetryAction></section></main>;
  if (state.phase !== "authenticated" || !state.account) return <main className="real-auth-page"><p role="status">{state.phase === "logout-pending" ? "Đang đăng xuất…" : "Đang kiểm tra phiên…"}</p></main>;
  return <AuthenticatedWorkspace key={state.account.id} userId={state.account.id} name={state.account.fullName} />;
}

function AuthenticatedWorkspace({ userId, name }: { userId: string; name: string }) {
  const { state, session } = useAuthSession();
  const [page, setPage] = useState(1), [tenantId, setTenantId] = useState("");
  const tenants = useQuery({ ...readOptions, queryKey: ["workspace", userId, "tenants", page], queryFn: ({ signal }) => workspaceApi.tenants(page, signal) });
  const tenant = tenants.data?.tenants.find(item => item.id === tenantId);
  return <div className="live-workspace">
    <a className="skip-link" href="#live-main">Đến nội dung chính</a>
    <header className="live-header"><Link className="real-auth-brand" to="/account">Minh Tâm</Link><span>{name}</span><Link to="/account">Tài khoản</Link><RetryAction retryAt={state.retryAt} onRetry={session.logout}>Đăng xuất</RetryAction></header>
    <main id="live-main" className="live-main">
      {state.message && <p role="alert">{state.message}</p>}
      <section className="panel live-scope" aria-label="Chọn tổ chức">
        <label htmlFor="live-tenant">Tổ chức</label>
        {tenants.isError ? <ReadError error={tenants.error} onRetry={() => void tenants.refetch()} /> : tenants.isPending ? <p role="status">Đang tải tổ chức…</p> : <>
          {tenants.data.tenants.length === 0 ? <EmptyState title="Chưa có tổ chức" description="Tài khoản chưa có tổ chức khả dụng trong trang này." /> : <SelectField id="live-tenant" value={tenantId} onChange={event => setTenantId(event.target.value)}><option value="">Chọn tổ chức</option>{tenants.data.tenants.map(item => <option key={item.id} value={item.id}>{item.code} · {item.name}</option>)}</SelectField>}
          {tenants.data.pagination.totalPages > 1 && <Pagination page={page} pageSize={tenants.data.pagination.limit} total={tenants.data.pagination.total} onPageChange={next => { setTenantId(""); setPage(next); }} />}
        </>}
      </section>
      {tenant && !tenants.isError ? <TenantWorkspace key={tenant.id} tenant={tenant} userId={userId} /> : <p className="muted-copy">Chọn tổ chức để xem tài liệu và báo cáo.</p>}
    </main>
  </div>;
}

function TenantWorkspace({ tenant, userId }: { tenant: TenantSummary; userId: string }) {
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
  const feedback = feedbackEnabled() && pathname === "/workspace/feedback";
  const known = feedback || overview || pathname === "/workspace/documents";
  return <>
    <nav className="live-tabs" aria-label="Điều hướng không gian tài liệu">{dashboard && <Link to="/workspace/dashboard" aria-current={overview ? "page" : undefined}>Tổng quan</Link>}<Link to="/workspace/documents" aria-current={pathname === "/workspace/documents" ? "page" : undefined}>Tài liệu</Link>
      {feedbackEnabled() && <Link to="/workspace/feedback" aria-current={feedback ? "page" : undefined}>Phản hồi</Link>}
    </nav>
    <section className="panel live-scope" aria-label="Chọn môn học">
      <label htmlFor="live-course">Môn học</label>
      {courses.isError ? <ReadError error={courses.error} onRetry={() => void courses.refetch()} /> : courses.isPending ? <p role="status">Đang tải môn học…</p> : <>
        <SelectField id="live-course" value={courseId} onChange={event => { setSelected(null); setCourseId(event.target.value); }}><option value="">Tất cả môn học được phép</option>{courses.data.courses.map(course => <option key={course.id} value={course.id}>{course.code} · {course.name}</option>)}</SelectField>
        {courses.data.pagination.totalPages > 1 && <Pagination page={coursePage} pageSize={courses.data.pagination.limit} total={courses.data.pagination.total} onPageChange={next => { setSelected(null); setCourseId(""); setCoursePage(next); }} />}
      </>}
    </section>
    {!known ? <NotFoundPage /> : !courses.isError && courses.isSuccess && <div key={courseId || "all"}>
      {feedback ? (dashboard ? <ReviewPage scope={scope} /> : <StudentFeedbackPage scope={scope} courses={courses.data.courses} />)
        : overview ? dashboard ? <LiveOverviewPage scope={scope} onOpen={document => { setSelected(document); navigate("/workspace/documents"); }} /> : <p role="alert">Bạn không có quyền xem báo cáo tổng quan.</p>
        : <LiveDocumentsPage scope={scope} courses={courses.data.courses} selected={selected} onSelect={setSelected} />}
    </div>}
  </>;
}
