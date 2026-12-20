import { Button, EmptyState, Pagination, SectionCard } from "../../../shared/ui/Primitives";
import { formatInstant } from "../../workspace/model/readQueries";
import type { RunPage, RunSummary } from "../api/evaluationApi.types";
import { formatMetricValue, runStatusLabel } from "../model/evaluationHelpers";

export function EvaluationHistoryCard({
  runsPage,
  loading,
  error,
  selectedRunId,
  page,
  onPageChange,
  onSelectRun,
  onRetry,
}: {
  runsPage?: RunPage;
  loading: boolean;
  error?: string;
  selectedRunId: string | null;
  page: number;
  onPageChange: (nextPage: number) => void;
  onSelectRun: (run: RunSummary) => void;
  onRetry: () => void;
}) {
  const items = runsPage?.items ?? [];
  const measuredTrend = [...items]
    .filter((item) => item.summary.values.answerQuality !== null)
    .slice(0, 6)
    .reverse();

  const chartPoints = measuredTrend
    .map((item, index) => {
      const value = item.summary.values.answerQuality ?? 0;
      const x =
        measuredTrend.length === 1
          ? 180
          : 20 + index * (320 / Math.max(1, measuredTrend.length - 1));
      const y = 132 - value * 1.08;
      return `${x},${y}`;
    })
    .join(" ");

  return (
    <SectionCard
      title="Lịch sử & Xu hướng chất lượng"
      subtitle="Các lần chạy gần nhất và độ phủ từ vựng (Token F1) thực đo"
      action={
        <Button variant="ghost" icon="refresh" onClick={onRetry} disabled={loading}>
          Làm mới
        </Button>
      }
    >
      {error ? (
        <div className="eval-form-alert" role="alert">
          <p>{error}</p>
          <Button variant="secondary" onClick={onRetry}>
            Thử lại
          </Button>
        </div>
      ) : loading ? (
        <p role="status">Đang tải lịch sử lần chạy…</p>
      ) : items.length === 0 ? (
        <EmptyState
          title="Chưa có lịch sử chạy"
          description="Các lần chạy đánh giá của tổ chức/bộ đang chọn sẽ xuất hiện tại đây."
        />
      ) : (
        <>
          {measuredTrend.length > 0 ? (
            <div
              className="line-chart"
              role="img"
              aria-label={`Token F1 qua ${measuredTrend.length} lần chạy đã đo: ${measuredTrend
                .map((item) => formatMetricValue(item.summary.values.answerQuality))
                .join(", ")}`}
            >
              <div className="line-chart-labels">
                <span>100%</span>
                <span>75%</span>
                <span>50%</span>
                <span>25%</span>
              </div>
              <svg viewBox="0 0 360 150" preserveAspectRatio="none" aria-hidden="true">
                {[24, 51, 78, 105, 132].map((y) => (
                  <line key={y} x1="18" x2="342" y1={y} y2={y} className="chart-gridline" />
                ))}
                {measuredTrend.length > 1 && <polyline points={chartPoints} className="chart-line" />}
                {measuredTrend.map((item, index) => {
                  const value = item.summary.values.answerQuality ?? 0;
                  const x =
                    measuredTrend.length === 1
                      ? 180
                      : 20 + index * (320 / Math.max(1, measuredTrend.length - 1));
                  const y = 132 - value * 1.08;
                  return <circle key={item.id} cx={x} cy={y} r="4" className="chart-point" />;
                })}
              </svg>
              <div className="line-chart-x">
                {measuredTrend.map((item, index) => (
                  <span key={item.id}>#{index + 1}</span>
                ))}
              </div>
            </div>
          ) : (
            <p className="muted-copy">Chưa có lần chạy nào có chỉ số Token F1 thực đo để vẽ xu hướng.</p>
          )}

          <ul className="eval-history-list">
            {items.map((run) => {
              const active = run.id === selectedRunId;
              return (
                <li key={run.id} className={active ? "eval-history-item is-active" : "eval-history-item"}>
                  <div className="eval-history-copy">
                    <strong>
                      {run.setName} <small>(rev {run.setRevision})</small>
                    </strong>
                    <span>
                      {runStatusLabel(run.status)} · {run.summary.completed}/{run.summary.total} câu · Token F1:{" "}
                      {formatMetricValue(run.summary.values.answerQuality)}
                    </span>
                    <small>{formatInstant(run.createdAt)}</small>
                  </div>
                  <Button
                    variant={active ? "primary" : "secondary"}
                    onClick={() => onSelectRun(run)}
                  >
                    {active ? "Đang xem" : "Xem chi tiết"}
                  </Button>
                </li>
              );
            })}
          </ul>

          {runsPage && runsPage.totalPages > 1 && (
            <Pagination
              page={page}
              pageSize={runsPage.pageSize}
              total={runsPage.total}
              onPageChange={onPageChange}
            />
          )}
        </>
      )}
    </SectionCard>
  );
}
