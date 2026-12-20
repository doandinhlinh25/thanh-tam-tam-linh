import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button, PageHeading } from "../../../shared/ui/Primitives";
import { workspaceApi } from "../../workspace/api/workspaceApi";
import type { TenantSummary } from "../../workspace/api/workspaceApi.types";
import { formatInstant, readOptions, workspaceKey } from "../../workspace/model/readQueries";
import { aiUsageApi } from "../api/aiUsageApi";
import type { AiUsageQuery } from "../api/aiUsageApi.types";
import { AiUsageError } from "../components/AiUsageError";
import { AiUsageFilters } from "../components/AiUsageFilters";
import { QuotaCards } from "../components/QuotaCards";
import { UsageTable } from "../components/UsageTable";
import { UsageTotals } from "../components/UsageTotals";
import {
  defaultFilterDraft,
  draftToQuery,
  utcPresetRange,
  validateFilterDraft,
  type AiUsageFilterDraft,
  type FilterValidationResult,
} from "../model/filters";
import "./aiUsage.css";

interface AiUsagePageProps {
  userId: string;
  tenant: TenantSummary;
}

export default function AiUsagePage({ userId, tenant }: AiUsagePageProps) {
  const [draft, setDraft] = useState<AiUsageFilterDraft>(defaultFilterDraft);
  const [validation, setValidation] = useState<FilterValidationResult>({ valid: true });
  const [applied, setApplied] = useState<AiUsageQuery>(() => draftToQuery(defaultFilterDraft(), 1));
  const [coursePage, setCoursePage] = useState(1);

  const coursesQuery = useQuery({
    ...readOptions,
    queryKey: workspaceKey({ userId, tenantId: tenant.id }, "ai-usage-courses", coursePage),
    queryFn: ({ signal }) => workspaceApi.courses(tenant.id, coursePage, signal),
  });

  const reportQuery = useQuery({
    ...readOptions,
    queryKey: ["workspace", userId, tenant.id, "ai-usage", applied] as const,
    queryFn: ({ signal }) => aiUsageApi.report(tenant.id, applied, signal),
  });

  function sameQuery(a: AiUsageQuery, b: AiUsageQuery) {
    return (
      a.from === b.from &&
      a.to === b.to &&
      a.courseId === b.courseId &&
      a.model === b.model &&
      a.groupBy === b.groupBy &&
      a.page === b.page &&
      a.pageSize === b.pageSize
    );
  }

  function applyDraft(nextDraft: AiUsageFilterDraft) {
    const check = validateFilterDraft(nextDraft);
    setValidation(check);
    if (!check.valid) return;
    const nextQuery = draftToQuery(nextDraft, 1);
    if (reportQuery.isError && sameQuery(applied, nextQuery)) {
      void reportQuery.refetch();
      return;
    }
    setApplied(nextQuery);
  }

  function handlePreset(days: 7 | 30 | 90) {
    const range = utcPresetRange(days);
    const nextDraft = { ...draft, from: range.from, to: range.to };
    setDraft(nextDraft);
    applyDraft(nextDraft);
  }

  function handleReset() {
    const fresh = defaultFilterDraft();
    setDraft(fresh);
    setValidation({ valid: true });
    const nextQuery = draftToQuery(fresh, 1);
    if (reportQuery.isError && sameQuery(applied, nextQuery)) {
      void reportQuery.refetch();
      return;
    }
    setApplied(nextQuery);
  }

  function handleClearCourse() {
    setDraft(current => ({ ...current, courseId: "" }));
    setApplied(current => {
      const { courseId: _removed, ...rest } = current;
      return { ...rest, page: 1 };
    });
  }

  function handlePageChange(nextPage: number) {
    setApplied(current => ({ ...current, page: nextPage }));
  }

  const data = reportQuery.data;

  return (
    <div className="page-stack ai-usage-page">
      <PageHeading
        title="Báo cáo tiêu thụ AI"
        description={`Thống kê phản hồi trợ lý theo môn học (giờ UTC) cho tổ chức ${tenant.code} · ${tenant.name}.`}
        action={
          <Button icon="refresh" disabled={reportQuery.isFetching} onClick={() => void reportQuery.refetch()}>
            Làm mới báo cáo
          </Button>
        }
      />

      <AiUsageFilters
        draft={draft}
        validation={validation}
        courses={coursesQuery.data?.courses ?? []}
        coursePagination={coursesQuery.data?.pagination}
        coursesLoading={coursesQuery.isPending}
        coursesError={coursesQuery.isError}
        disabled={reportQuery.isFetching}
        onChange={next => {
          setDraft(next);
          if (!validation.valid) setValidation(validateFilterDraft(next));
        }}
        onPreset={handlePreset}
        onCoursePageChange={next => {
          setCoursePage(next);
          setDraft(current => ({ ...current, courseId: "" }));
        }}
        onApply={() => applyDraft(draft)}
        onReset={handleReset}
      />

      {reportQuery.isError ? (
        <AiUsageError
          error={reportQuery.error}
          hasCourseFilter={Boolean(applied.courseId)}
          onRetry={() => void reportQuery.refetch()}
          onClearCourse={handleClearCourse}
        />
      ) : reportQuery.isPending || !data ? (
        <p role="status">Đang tải báo cáo tiêu thụ AI…</p>
      ) : (
        <>
          <p className="muted-copy">
            Cập nhật lúc {formatInstant(data.asOf)} · Múi giờ báo cáo: <strong>{data.timezone}</strong> · Phạm vi dữ liệu: phản hồi trợ lý theo môn học đã lưu.
          </p>
          <QuotaCards quota={data.quota} />
          <UsageTotals totals={data.totals} from={data.from} to={data.to} />
          <UsageTable
            groupBy={data.groupBy}
            items={data.items}
            page={data.page}
            pageSize={data.pageSize}
            totalGroups={data.totalGroups}
            totalPages={data.totalPages}
            onPageChange={handlePageChange}
          />
        </>
      )}
    </div>
  );
}
