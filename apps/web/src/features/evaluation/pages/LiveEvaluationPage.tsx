import { useCallback, useEffect, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuthSession } from "../../auth/model/AuthSessionProvider";
import { RetryAction } from "../../auth/components/RetryAction";
import { workspaceApi } from "../../workspace/api/workspaceApi";
import type { CourseSummary, TenantSummary } from "../../workspace/api/workspaceApi.types";
import { workspaceEnabled } from "../../workspace/config/workspaceConfig";
import { ReadError } from "../../workspace/components/ReadError";
import { readOptions } from "../../workspace/model/readQueries";
import {
  Button,
  EmptyState,
  Modal,
  PageHeading,
  Pagination,
  SearchInput,
  SectionCard,
  SelectField,
  Toast,
} from "../../../shared/ui/Primitives";
import { evaluationApi } from "../api/evaluationApi";
import type {
  CreateSetInput,
  ExportFormat,
  RunSummary,
  RunView,
  SetSummary,
  UpdateSetInput,
} from "../api/evaluationApi.types";
import { EvaluationHistoryCard } from "../components/EvaluationHistoryCard";
import { EvaluationRunPanel } from "../components/EvaluationRunPanel";
import { EvaluationSetModal } from "../components/EvaluationSetModal";
import { mapEvaluationError } from "../model/evaluationHelpers";

const EMPTY_COURSES: CourseSummary[] = [];

const evalKey = (userId: string, tenantId: string, ...parts: unknown[]) => [
  "evaluation",
  userId,
  tenantId,
  ...parts,
];

export function LiveEvaluationPage() {
  const { state, session } = useAuthSession();
  if (["anonymous", "unavailable", "mfa", "factor-pending", "login-pending"].includes(state.phase)) {
    return <Navigate to="/login" replace />;
  }
  if (state.phase === "error") {
    return (
      <main className="real-auth-page">
        <section className="real-auth-card">
          <p role="alert">{state.message}</p>
          <RetryAction retryAt={state.retryAt} onRetry={session.refresh}>
            Thử lại
          </RetryAction>
        </section>
      </main>
    );
  }
  if (state.phase !== "authenticated" || !state.account) {
    return (
      <main className="real-auth-page">
        <p role="status">{state.phase === "logout-pending" ? "Đang đăng xuất…" : "Đang kiểm tra phiên…"}</p>
      </main>
    );
  }
  return <AuthenticatedEvaluation key={state.account.id} userId={state.account.id} name={state.account.fullName} />;
}

function AuthenticatedEvaluation({ userId, name }: { userId: string; name: string }) {
  const { state, session } = useAuthSession();
  const [tenantPage, setTenantPage] = useState(1);
  const [tenantId, setTenantId] = useState("");
  const tenants = useQuery({
    ...readOptions,
    queryKey: ["workspace", userId, "tenants", tenantPage],
    queryFn: ({ signal }) => workspaceApi.tenants(tenantPage, signal),
  });
  const tenant = tenants.data?.tenants.find((item) => item.id === tenantId);

  return (
    <div className="live-workspace">
      <a className="skip-link" href="#eval-main">
        Đến nội dung chính
      </a>
      <header className="live-header">
        <Link className="real-auth-brand" to="/account">
          Minh Tâm
        </Link>
        <span>{name}</span>
        {workspaceEnabled() && <Link to="/workspace">Không gian tài liệu</Link>}
        <Link to="/account">Tài khoản</Link>
        <RetryAction retryAt={state.retryAt} onRetry={session.logout}>
          Đăng xuất
        </RetryAction>
      </header>
      <main id="eval-main" className="live-main">
        {state.message && <p role="alert">{state.message}</p>}
        <section className="panel live-scope" aria-label="Chọn tổ chức đánh giá">
          <label htmlFor="eval-tenant">Tổ chức</label>
          {tenants.isError ? (
            <ReadError error={tenants.error} onRetry={() => void tenants.refetch()} />
          ) : tenants.isPending ? (
            <p role="status">Đang tải tổ chức…</p>
          ) : (
            <>
              {tenants.data.tenants.length === 0 ? (
                <EmptyState
                  title="Chưa có tổ chức"
                  description="Tài khoản chưa có tổ chức khả dụng trong trang này."
                />
              ) : (
                <SelectField
                  id="eval-tenant"
                  value={tenantId}
                  onChange={(event) => setTenantId(event.target.value)}
                >
                  <option value="">Chọn tổ chức</option>
                  {tenants.data.tenants.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.code} · {item.name}
                    </option>
                  ))}
                </SelectField>
              )}
              {tenants.data.pagination.totalPages > 1 && (
                <Pagination
                  page={tenantPage}
                  pageSize={tenants.data.pagination.limit}
                  total={tenants.data.pagination.total}
                  onPageChange={(next) => {
                    setTenantId("");
                    setTenantPage(next);
                  }}
                />
              )}
            </>
          )}
        </section>

        {tenant && !tenants.isError ? (
          <TenantEvaluation key={tenant.id} tenant={tenant} userId={userId} />
        ) : (
          <p className="muted-copy">Chọn tổ chức để quản lý bộ đánh giá AI và chạy kiểm thử theo môn học.</p>
        )}
      </main>
    </div>
  );
}

function TenantEvaluation({ tenant, userId }: { tenant: TenantSummary; userId: string }) {
  const { session } = useAuthSession();
  const queryClient = useQueryClient();

  const [coursePage, setCoursePage] = useState(1);
  const [courseId, setCourseId] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [setPage, setSetPage] = useState(1);
  const [runPage, setRunPage] = useState(1);

  const [selectedSetId, setSelectedSetId] = useState<string | null>(null);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [liveRun, setLiveRun] = useState<RunView | null>(null);

  const [modalMode, setModalMode] = useState<"create" | "edit" | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SetSummary | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [toast, setToast] = useState<string | null>(null);

  const dismissToast = useCallback(() => setToast(null), []);
  const handleSessionExpired = useCallback(() => session.revalidate(), [session]);
  const isStudent = tenant.role === "student";

  const coursesQuery = useQuery({
    ...readOptions,
    queryKey: ["workspace", userId, tenant.id, "courses", coursePage],
    queryFn: ({ signal }) => workspaceApi.courses(tenant.id, coursePage, signal),
  });
  const courses = coursesQuery.data?.courses ?? EMPTY_COURSES;

  const setsQuery = useQuery({
    ...readOptions,
    enabled: !isStudent,
    queryKey: evalKey(userId, tenant.id, "sets", setPage, courseId, appliedQuery),
    queryFn: ({ signal }) =>
      evaluationApi.listSets(
        tenant.id,
        {
          page: setPage,
          pageSize: 10,
          ...(courseId ? { courseId } : {}),
          ...(appliedQuery ? { q: appliedQuery } : {}),
        },
        signal,
      ),
  });

  const setDetailQuery = useQuery({
    ...readOptions,
    enabled: !isStudent && selectedSetId !== null,
    queryKey: evalKey(userId, tenant.id, "set", selectedSetId),
    queryFn: ({ signal }) => evaluationApi.getSet(tenant.id, selectedSetId!, signal),
  });

  const runsQuery = useQuery({
    ...readOptions,
    enabled: !isStudent,
    queryKey: evalKey(userId, tenant.id, "runs", runPage, courseId, selectedSetId),
    queryFn: ({ signal }) =>
      evaluationApi.listRuns(
        tenant.id,
        {
          page: runPage,
          pageSize: 6,
          ...(courseId ? { courseId } : {}),
          ...(selectedSetId ? { setId: selectedSetId } : {}),
        },
        signal,
      ),
  });

  const runDetailQuery = useQuery({
    ...readOptions,
    enabled: !isStudent && selectedRunId !== null && liveRun?.id !== selectedRunId,
    queryKey: evalKey(userId, tenant.id, "run", selectedRunId),
    queryFn: ({ signal }) => evaluationApi.getRun(tenant.id, selectedRunId!, signal),
  });

  useEffect(() => {
    if (runDetailQuery.data && runDetailQuery.data.id === selectedRunId) {
      setLiveRun(runDetailQuery.data);
    }
  }, [runDetailQuery.data, selectedRunId]);

  // Auto-select first set when list loads and nothing is selected yet.
  useEffect(() => {
    const items = setsQuery.data?.items;
    if (!items || items.length === 0) return;
    if (!selectedSetId) {
      setSelectedSetId(items[0].id);
    }
  }, [setsQuery.data, selectedSetId]);

  const refreshSets = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: evalKey(userId, tenant.id, "sets") });
    if (selectedSetId) {
      void queryClient.invalidateQueries({ queryKey: evalKey(userId, tenant.id, "set", selectedSetId) });
    }
  }, [queryClient, selectedSetId, tenant.id, userId]);

  const refreshRuns = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: evalKey(userId, tenant.id, "runs") });
  }, [queryClient, tenant.id, userId]);

  const handleCreateSet = async (input: CreateSetInput, idempotencyKey: string) => {
    const created = await session.withCsrf(userId, (csrf) =>
      evaluationApi.createSet(tenant.id, input, csrf, idempotencyKey),
    );
    setSelectedSetId(created.id);
    setSetPage(1);
    queryClient.setQueryData(evalKey(userId, tenant.id, "set", created.id), created);
    refreshSets();
    setToast(`Đã tạo bộ đánh giá "${created.name}".`);
  };

  const handleUpdateSet = async (setId: string, input: UpdateSetInput) => {
    const updated = await session.withCsrf(userId, (csrf) =>
      evaluationApi.updateSet(tenant.id, setId, input, csrf),
    );
    queryClient.setQueryData(evalKey(userId, tenant.id, "set", updated.id), updated);
    refreshSets();
    setToast(`Đã cập nhật "${updated.name}" (rev ${updated.revision}).`);
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    setDeleteError("");
    try {
      await session.withCsrf(userId, (csrf) =>
        evaluationApi.deleteSet(tenant.id, deleteTarget.id, deleteTarget.revision, csrf),
      );
      if (selectedSetId === deleteTarget.id) {
        setSelectedSetId(null);
      }
      setDeleteTarget(null);
      refreshSets();
      refreshRuns();
      setToast(`Đã xóa mềm bộ đánh giá "${deleteTarget.name}". Lịch sử chạy vẫn được giữ nguyên.`);
    } catch (error) {
      const mapped = mapEvaluationError(error, "Không thể xóa bộ đánh giá.");
      if (mapped.expired) handleSessionExpired();
      setDeleteError(mapped.message);
    } finally {
      setDeleting(false);
    }
  };

  const handleStartRun = async (setId: string, setRevision: number, idempotencyKey: string): Promise<RunView> => {
    const started = await session.withCsrf(userId, (csrf) =>
      evaluationApi.startRun(tenant.id, setId, setRevision, csrf, idempotencyKey),
    );
    void queryClient.cancelQueries({ queryKey: evalKey(userId, tenant.id, "run", started.id) });
    setSelectedRunId(started.id);
    setLiveRun(started);
    queryClient.setQueryData(evalKey(userId, tenant.id, "run", started.id), started);
    return started;
  };

  const handleAdvanceRun = async (runId: string, expectedIndex: number): Promise<RunView> => {
    const updated = await session.withCsrf(userId, (csrf) =>
      evaluationApi.advanceRun(tenant.id, runId, expectedIndex, csrf),
    );
    void queryClient.cancelQueries({ queryKey: evalKey(userId, tenant.id, "run", updated.id) });
    queryClient.setQueryData(evalKey(userId, tenant.id, "run", updated.id), updated);
    return updated;
  };

  const handleCancelRun = async (runId: string): Promise<RunView> => {
    const cancelled = await session.withCsrf(userId, (csrf) =>
      evaluationApi.cancelRun(tenant.id, runId, csrf),
    );
    void queryClient.cancelQueries({ queryKey: evalKey(userId, tenant.id, "run", cancelled.id) });
    queryClient.setQueryData(evalKey(userId, tenant.id, "run", cancelled.id), cancelled);
    return cancelled;
  };

  const handleExportRun = async (runId: string, format: ExportFormat) => {
    const result = await evaluationApi.exportRun(tenant.id, runId, format);
    return { blob: result.blob, filename: result.filename };
  };

  const handleSelectRun = (run: RunSummary) => {
    setSelectedRunId(run.id);
    if (liveRun?.id !== run.id) setLiveRun(null);
  };

  const setsMappedError = setsQuery.isError ? mapEvaluationError(setsQuery.error) : null;
  const setDetailMappedError = setDetailQuery.isError ? mapEvaluationError(setDetailQuery.error) : null;
  const runsMappedError = runsQuery.isError ? mapEvaluationError(runsQuery.error) : null;
  const runDetailMappedError = runDetailQuery.isError ? mapEvaluationError(runDetailQuery.error) : null;

  useEffect(() => {
    if (
      setsMappedError?.expired ||
      setDetailMappedError?.expired ||
      runsMappedError?.expired ||
      runDetailMappedError?.expired
    ) {
      handleSessionExpired();
    }
  }, [
    setsMappedError?.expired,
    setDetailMappedError?.expired,
    runsMappedError?.expired,
    runDetailMappedError?.expired,
    handleSessionExpired,
  ]);

  useEffect(() => {
    if (modalMode === "edit" && setDetailQuery.isError) {
      setModalMode(null);
    }
  }, [modalMode, setDetailQuery.isError]);

  const activeRun = liveRun && liveRun.id === selectedRunId ? liveRun : runDetailQuery.data ?? null;

  return (
    <div className="page-stack">
      <PageHeading
        eyebrow="ĐÁNH GIÁ AI THEO MÔN HỌC"
        title="Đánh giá AI"
        description="Quản lý bộ câu hỏi đánh giá, chạy kiểm thử trực tiếp từng câu qua pipeline thật và xuất báo cáo CSV/JSON."
        action={
          !isStudent && (
            <Button
              variant="primary"
              icon="plus"
              disabled={courses.length === 0}
              onClick={() => setModalMode("create")}
            >
              Tạo bộ đánh giá
            </Button>
          )
        }
      />

      {isStudent ? (
        <SectionCard title="Không có quyền truy cập">
          <p role="alert">
            Tài khoản sinh viên không có quyền quản lý hoặc chạy Đánh giá AI. Chức năng này dành cho quản trị tổ chức
            hoặc giảng viên phụ trách môn học.
          </p>
        </SectionCard>
      ) : (
        <>
          <section className="panel live-scope" aria-label="Lọc theo môn học">
            <label htmlFor="eval-course">Môn học</label>
            {coursesQuery.isError ? (
              <ReadError error={coursesQuery.error} onRetry={() => void coursesQuery.refetch()} />
            ) : coursesQuery.isPending ? (
              <p role="status">Đang tải môn học…</p>
            ) : (
              <>
                <SelectField
                  id="eval-course"
                  value={courseId}
                  onChange={(event) => {
                    setCourseId(event.target.value);
                    setSetPage(1);
                    setRunPage(1);
                    setSelectedSetId(null);
                    setSelectedRunId(null);
                    setLiveRun(null);
                  }}
                >
                  <option value="">Tất cả môn học được phép</option>
                  {courses.map((course) => (
                    <option key={course.id} value={course.id}>
                      {course.code} · {course.name}
                    </option>
                  ))}
                </SelectField>
                {coursesQuery.data.pagination.totalPages > 1 && (
                  <Pagination
                    page={coursePage}
                    pageSize={coursesQuery.data.pagination.limit}
                    total={coursesQuery.data.pagination.total}
                    onPageChange={(next) => {
                      setCourseId("");
                      setCoursePage(next);
                      setSetPage(1);
                      setRunPage(1);
                      setSelectedSetId(null);
                      setSelectedRunId(null);
                      setLiveRun(null);
                    }}
                  />
                )}
              </>
            )}
          </section>

          <div className="eval-live-grid">
            <SectionCard
              title="Bộ đánh giá"
              subtitle="Chọn bộ câu hỏi để chỉnh sửa hoặc khởi chạy đánh giá"
              action={
                <Button variant="ghost" icon="refresh" onClick={() => void setsQuery.refetch()}>
                  Làm mới
                </Button>
              }
            >
              <form
                className="live-search eval-set-search"
                onSubmit={(event) => {
                  event.preventDefault();
                  setAppliedQuery(searchInput.trim());
                  setSetPage(1);
                }}
              >
                <SearchInput
                  aria-label="Tìm kiếm bộ đánh giá"
                  placeholder="Tìm theo tên bộ đánh giá…"
                  value={searchInput}
                  onChange={(event) => setSearchInput(event.target.value)}
                />
                <Button type="submit">Tìm</Button>
              </form>

              {setsMappedError ? (
                <div className="eval-form-alert" role="alert">
                  <p>{setsMappedError.message}</p>
                  {!setsMappedError.expired && !setsMappedError.featureDisabled && (
                    <RetryAction
                      retryAt={setsMappedError.retryAt}
                      onRetry={async () => {
                        await setsQuery.refetch();
                      }}
                    >
                      Thử lại
                    </RetryAction>
                  )}
                </div>
              ) : setsQuery.isPending || !setsQuery.data ? (
                <p role="status">Đang tải danh sách bộ đánh giá…</p>
              ) : setsQuery.data.items.length === 0 ? (
                <EmptyState
                  title="Chưa có bộ đánh giá"
                  description="Tạo bộ đánh giá mới gắn với môn học để bắt đầu đo chất lượng câu trả lời."
                />
              ) : (
                <>
                  <ul className="eval-set-list">
                    {setsQuery.data.items.map((item) => {
                      const active = item.id === selectedSetId;
                      const course = courses.find((c) => c.id === item.courseId);
                      return (
                        <li key={item.id} className={active ? "eval-set-item is-active" : "eval-set-item"}>
                          <button
                            type="button"
                            className="eval-set-select-btn"
                            aria-current={active ? "true" : undefined}
                            onClick={() => {
                              if (selectedSetId !== item.id) {
                                setSelectedSetId(item.id);
                                setSelectedRunId(null);
                                setLiveRun(null);
                                setRunPage(1);
                              }
                            }}
                          >
                            <strong>{item.name}</strong>
                            <span>
                              {course ? `${course.code} · ` : ""}
                              {item.questionCount} câu · Rev {item.revision}
                            </span>
                          </button>
                          <div className="eval-set-item-actions">
                            <Button
                              variant="ghost"
                              onClick={() => {
                                if (selectedSetId !== item.id) {
                                  setSelectedSetId(item.id);
                                  setSelectedRunId(null);
                                  setLiveRun(null);
                                  setRunPage(1);
                                }
                                setModalMode("edit");
                              }}
                              aria-label={`Chỉnh sửa ${item.name}`}
                            >
                              Sửa
                            </Button>
                            <Button
                              variant="ghost"
                              onClick={() => {
                                setDeleteError("");
                                setDeleteTarget(item);
                              }}
                              aria-label={`Xóa ${item.name}`}
                            >
                              Xóa
                            </Button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                  {setsQuery.data.totalPages > 1 && (
                    <Pagination
                      page={setPage}
                      pageSize={setsQuery.data.pageSize}
                      total={setsQuery.data.total}
                      onPageChange={setSetPage}
                    />
                  )}
                </>
              )}
            </SectionCard>

            <EvaluationHistoryCard
              runsPage={runsQuery.data}
              loading={runsQuery.isPending}
              error={runsMappedError?.message}
              selectedRunId={selectedRunId}
              page={runPage}
              onPageChange={setRunPage}
              onSelectRun={handleSelectRun}
              onRetry={() => void runsQuery.refetch()}
            />
          </div>

          {setDetailMappedError && (
            <div className="eval-form-alert" role="alert">
              <p>Không tải được chi tiết bộ đánh giá: {setDetailMappedError.message}</p>
              {!setDetailMappedError.expired && !setDetailMappedError.featureDisabled && (
                <RetryAction
                  retryAt={setDetailMappedError.retryAt}
                  onRetry={async () => {
                    await setDetailQuery.refetch();
                  }}
                >
                  Thử lại
                </RetryAction>
              )}
            </div>
          )}

          <EvaluationRunPanel
            tenantId={tenant.id}
            selectedSet={setDetailQuery.data}
            activeRun={activeRun}
            loadingRun={selectedRunId !== null && !liveRun && runDetailQuery.isPending}
            runError={runDetailMappedError?.message}
            runErrorRetryAt={runDetailMappedError?.retryAt}
            onRetryRun={() => {
              void runDetailQuery.refetch();
            }}
            onRunUpdated={(run) => {
              setSelectedRunId(run.id);
              setLiveRun(run);
            }}
            onStartRun={handleStartRun}
            onAdvanceRun={handleAdvanceRun}
            onCancelRun={handleCancelRun}
            onExportRun={handleExportRun}
            onRefreshRuns={refreshRuns}
            onSessionExpired={handleSessionExpired}
            disabledByRole={isStudent}
          />
        </>
      )}

      <EvaluationSetModal
        open={modalMode !== null && (modalMode === "create" || Boolean(setDetailQuery.data))}
        mode={modalMode ?? "create"}
        courses={courses}
        defaultCourseId={courseId}
        initialSet={modalMode === "edit" ? setDetailQuery.data : undefined}
        onClose={() => setModalMode(null)}
        onCreate={handleCreateSet}
        onUpdate={handleUpdateSet}
        onReloadSet={async () => {
          await setDetailQuery.refetch();
        }}
        onSessionExpired={handleSessionExpired}
      />

      <Modal
        open={deleteTarget !== null}
        title="Xóa mềm bộ đánh giá"
        description="Bộ đánh giá sẽ bị ẩn khỏi danh sách, nhưng toàn bộ lịch sử lần chạy trước đó vẫn được giữ nguyên."
        onClose={() => {
          if (!deleting) setDeleteTarget(null);
        }}
      >
        <div className="form-stack">
          <p className="confirm-copy">
            Bạn có chắc muốn xóa bộ <strong>{deleteTarget?.name}</strong> (rev {deleteTarget?.revision})?
          </p>
          {deleteError && (
            <p className="field-error" role="alert">
              {deleteError}
            </p>
          )}
          <div className="modal-footer">
            <Button type="button" disabled={deleting} onClick={() => setDeleteTarget(null)}>
              Hủy
            </Button>
            <Button type="button" variant="danger" disabled={deleting} onClick={() => void handleConfirmDelete()}>
              {deleting ? "Đang xóa…" : "Xác nhận xóa"}
            </Button>
          </div>
        </div>
      </Modal>

      <Toast message={toast} onClose={dismissToast} />
    </div>
  );
}
