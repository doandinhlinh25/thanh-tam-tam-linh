import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button, PageHeading } from "../../../shared/ui/Primitives";
import { workspaceApi } from "../../workspace/api/workspaceApi";
import type { TenantSummary } from "../../workspace/api/workspaceApi.types";
import { formatInstant, readOptions, workspaceKey } from "../../workspace/model/readQueries";
import { activityAuditApi } from "../api/activityAuditApi";
import type {
  ActivityExportFormat,
  ActivityFilterParams,
  ActivityWindow,
} from "../api/activityAuditApi.types";
import { ActivityDetailDialog } from "../components/ActivityDetailDialog";
import { ActivityError } from "../components/ActivityError";
import { ActivityFilters } from "../components/ActivityFilters";
import { ActivityTable } from "../components/ActivityTable";
import {
  buildExportQuery,
  buildListQuery,
  defaultActivityDraft,
  draftToFilterParams,
  utcPresetInputs,
  validateActivityDraft,
  type ActivityFilterDraft,
  type ActivityValidationResult,
} from "../model/filters";
import "./activityAudit.css";

interface ActivityAuditPageProps {
  userId: string;
  tenant: TenantSummary;
}

function sameFilters(a: ActivityFilterParams, b: ActivityFilterParams) {
  return (
    a.q === b.q &&
    a.action === b.action &&
    a.userId === b.userId &&
    a.targetUserId === b.targetUserId &&
    a.courseId === b.courseId &&
    a.from === b.from &&
    a.to === b.to
  );
}

export default function ActivityAuditPage({ userId, tenant }: ActivityAuditPageProps) {
  const [draft, setDraft] = useState<ActivityFilterDraft>(defaultActivityDraft);
  const [validation, setValidation] = useState<ActivityValidationResult>({ valid: true });
  const [appliedFilters, setAppliedFilters] = useState<ActivityFilterParams>({});
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [pinnedWindow, setPinnedWindow] = useState<ActivityWindow | undefined>();
  const [paginationWindow, setPaginationWindow] = useState<ActivityWindow | undefined>();
  const [coursePage, setCoursePage] = useState(1);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  const [exporting, setExporting] = useState<ActivityExportFormat | null>(null);
  const [exportError, setExportError] = useState<unknown>(null);
  const exportAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      exportAbortRef.current?.abort();
    };
  }, []);

  const listQueryParams = buildListQuery(appliedFilters, page, pageSize, paginationWindow);

  const coursesQuery = useQuery({
    ...readOptions,
    queryKey: workspaceKey({ userId, tenantId: tenant.id }, "activity-courses", coursePage),
    queryFn: ({ signal }) => workspaceApi.courses(tenant.id, coursePage, signal),
  });

  const listQuery = useQuery({
    ...readOptions,
    queryKey: ["workspace", userId, tenant.id, "activity-list", listQueryParams] as const,
    queryFn: ({ signal }) => activityAuditApi.list(tenant.id, listQueryParams, signal),
  });

  useEffect(() => {
    if (listQuery.isSuccess && !listQuery.isFetching && page === 1 && !paginationWindow) {
      setPinnedWindow(listQuery.data.window);
    }
  }, [listQuery.isSuccess, listQuery.isFetching, listQuery.data?.window, page, paginationWindow]);

  function applyDraft(nextDraft: ActivityFilterDraft) {
    const check = validateActivityDraft(nextDraft);
    setValidation(check);
    if (!check.valid) return;
    const nextFilters = draftToFilterParams(nextDraft);
    setExportError(null);
    if (
      listQuery.isError &&
      page === 1 &&
      !paginationWindow &&
      pageSize === nextDraft.pageSize &&
      sameFilters(appliedFilters, nextFilters)
    ) {
      setPinnedWindow(undefined);
      void listQuery.refetch();
      return;
    }
    setPaginationWindow(undefined);
    setPinnedWindow(undefined);
    setAppliedFilters(nextFilters);
    setPageSize(nextDraft.pageSize);
    setPage(1);
  }

  function handlePreset(days: 7 | 30 | 90) {
    const range = utcPresetInputs(days);
    const nextDraft = { ...draft, ...range };
    setDraft(nextDraft);
    applyDraft(nextDraft);
  }

  function handleReset() {
    const fresh = defaultActivityDraft();
    setDraft(fresh);
    setValidation({ valid: true });
    setExportError(null);
    const nextFilters = draftToFilterParams(fresh);
    if (
      listQuery.isError &&
      page === 1 &&
      !paginationWindow &&
      pageSize === fresh.pageSize &&
      sameFilters(appliedFilters, nextFilters)
    ) {
      setPinnedWindow(undefined);
      void listQuery.refetch();
      return;
    }
    setPaginationWindow(undefined);
    setPinnedWindow(undefined);
    setAppliedFilters(nextFilters);
    setPageSize(fresh.pageSize);
    setPage(1);
  }

  function handleRefresh() {
    setExportError(null);
    setPaginationWindow(undefined);
    setPinnedWindow(undefined);
    if (page !== 1) {
      setPage(1);
    } else if (!paginationWindow) {
      void listQuery.refetch();
    }
  }

  async function handleExport(format: ActivityExportFormat) {
    if (exporting) return;
    setExporting(format);
    setExportError(null);
    const controller = new AbortController();
    exportAbortRef.current = controller;
    try {
      const activeWindow = paginationWindow ?? pinnedWindow ?? listQuery.data?.window;
      const query = buildExportQuery(appliedFilters, format, activeWindow);
      const file = await activityAuditApi.exportFile(tenant.id, query, controller.signal);
      if (controller.signal.aborted) return;
      const url = URL.createObjectURL(file.blob);
      try {
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = file.filename;
        anchor.rel = "noopener";
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
      } finally {
        window.setTimeout(() => URL.revokeObjectURL(url), 0);
      }
    } catch (error) {
      if (!controller.signal.aborted) setExportError(error);
    } finally {
      if (exportAbortRef.current === controller) exportAbortRef.current = null;
      setExporting(null);
    }
  }

  function handleCloseDetail() {
    setSelectedEventId(null);
    triggerRef.current?.focus();
    triggerRef.current = null;
  }

  const data = listQuery.data;

  return (
    <div className="page-stack activity-page">
      <PageHeading
        title="Nhật ký hoạt động"
        description={`Lịch sử thao tác đã cam kết của ${tenant.name} (chỉ dành cho Chủ sở hữu / Quản trị viên).`}
        action={
          <div className="activity-heading-actions">
            <Button
              variant="secondary"
              disabled={Boolean(exporting) || listQuery.isError}
              onClick={() => void handleExport("csv")}
            >
              {exporting === "csv" ? "Đang xuất CSV…" : "Xuất CSV"}
            </Button>
            <Button
              variant="secondary"
              disabled={Boolean(exporting) || listQuery.isError}
              onClick={() => void handleExport("json")}
            >
              {exporting === "json" ? "Đang xuất JSON…" : "Xuất JSON"}
            </Button>
            <Button icon="refresh" disabled={listQuery.isFetching} onClick={handleRefresh}>
              Làm mới
            </Button>
          </div>
        }
      />

      {exportError !== null && (
        <ActivityError error={exportError} context="export" />
      )}

      <ActivityFilters
        draft={draft}
        validation={validation}
        courses={coursesQuery.data?.courses ?? []}
        coursePagination={coursesQuery.data?.pagination}
        coursesLoading={coursesQuery.isPending}
        coursesError={coursesQuery.isError}
        disabled={listQuery.isFetching || Boolean(exporting)}
        onChange={next => {
          setDraft(next);
          if (!validation.valid) setValidation(validateActivityDraft(next));
        }}
        onPreset={handlePreset}
        onCoursePageChange={setCoursePage}
        onApply={() => applyDraft(draft)}
        onReset={handleReset}
      />

      {listQuery.isError ? (
        <ActivityError error={listQuery.error} context="list" onRetry={() => void listQuery.refetch()} />
      ) : listQuery.isPending || !data ? (
        <p role="status">Đang tải nhật ký hoạt động…</p>
      ) : (
        <>
          <section className="activity-coverage" aria-label="Phạm vi dữ liệu nhật ký">
            <p>
              <strong>Phạm vi nhật ký:</strong> Các thao tác quản trị đã được ghi nhận trong tổ chức; không bao gồm thao tác thất bại, nhật ký đăng nhập, xử lý tài liệu, hội thoại hoặc gửi email. Khung thời gian đang xem: <strong>{formatInstant(data.window.from)}</strong> → <strong>{formatInstant(data.window.to)}</strong>. <span className="sr-only">Phạm vi nguồn nội bộ: {data.coverage.sources.join(", ")}</span>
            </p>
          </section>

          <ActivityTable
              currentUserId={userId}
              courses={coursesQuery.data?.courses}
            items={data.items}
            total={data.total}
            page={data.page}
            pageSize={data.pageSize}
            totalPages={data.totalPages}
            onPageChange={nextPage => {
              const win = paginationWindow ?? pinnedWindow ?? data.window;
              if (!paginationWindow) setPaginationWindow(win);
              if (!pinnedWindow) setPinnedWindow(win);
              setPage(nextPage);
            }}
            onSelectEvent={(eventId, trigger) => {
              triggerRef.current = trigger;
              setSelectedEventId(eventId);
            }}
          />
        </>
      )}

      {selectedEventId && (
        <ActivityDetailDialog
          userId={userId}
          tenantId={tenant.id}
          eventId={selectedEventId}
          onClose={handleCloseDetail}
        />
      )}
    </div>
  );
}
