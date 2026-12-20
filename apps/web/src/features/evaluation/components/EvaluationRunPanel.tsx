import { useCallback, useEffect, useRef, useState } from "react";
import { RetryAction } from "../../auth/components/RetryAction";
import { Icon } from "../../../shared/ui/Icon";
import { Button, EmptyState, SectionCard, StatCard } from "../../../shared/ui/Primitives";
import type { ExportFormat, RunView, SetView } from "../api/evaluationApi.types";
import {
  caseStatusLabel,
  createIdempotencyKey,
  formatMetricValue,
  isTerminalRunStatus,
  mapEvaluationError,
  runStatusLabel,
  triggerBlobDownload,
} from "../model/evaluationHelpers";

export function EvaluationRunPanel({
  tenantId,
  selectedSet,
  activeRun,
  loadingRun,
  runError,
  runErrorRetryAt,
  onRetryRun,
  onRunUpdated,
  onStartRun,
  onAdvanceRun,
  onCancelRun,
  onExportRun,
  onRefreshRuns,
  onSessionExpired,
  disabledByRole,
}: {
  tenantId: string;
  selectedSet?: SetView;
  activeRun: RunView | null;
  loadingRun: boolean;
  runError?: string;
  runErrorRetryAt?: number;
  onRetryRun?: () => void;
  onRunUpdated: (run: RunView) => void;
  onStartRun: (setId: string, setRevision: number, idempotencyKey: string) => Promise<RunView>;
  onAdvanceRun: (runId: string, expectedIndex: number) => Promise<RunView>;
  onCancelRun: (runId: string) => Promise<RunView>;
  onExportRun: (runId: string, format: ExportFormat) => Promise<{ blob: Blob; filename: string }>;
  onRefreshRuns: () => void;
  onSessionExpired: () => void;
  disabledByRole?: boolean;
}) {
  const [starting, setStarting] = useState(false);
  const [advancing, setAdvancing] = useState(false);
  const [paused, setPaused] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [exporting, setExporting] = useState<ExportFormat | null>(null);
  const [actionError, setActionError] = useState<string>("");
  const [retryAt, setRetryAt] = useState<number | undefined>(undefined);
  const [statusNotice, setStatusNotice] = useState<string>("");

  const loopIdRef = useRef(0);
  const pauseRequestedRef = useRef(false);
  const startKeyRef = useRef<{ target: string; key: string } | null>(null);
  const mountedRef = useRef(true);
  const selectedSetIdRef = useRef<string | null>(selectedSet?.id ?? null);
  selectedSetIdRef.current = selectedSet?.id ?? null;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      loopIdRef.current += 1;
    };
  }, []);

  // Stop any active loop and clear stale notices only when switching tenant or switching between two different runs.
  const activeRunId = activeRun?.id ?? null;
  const prevScopeRef = useRef<{ tenantId: string; runId: string | null }>({ tenantId, runId: activeRunId });
  useEffect(() => {
    const prev = prevScopeRef.current;
    prevScopeRef.current = { tenantId, runId: activeRunId };
    const tenantChanged = prev.tenantId !== tenantId;
    const switchedBetweenRuns = prev.runId !== null && prev.runId !== activeRunId;
    if (tenantChanged || switchedBetweenRuns) {
      loopIdRef.current += 1;
      setAdvancing(false);
      setActionError("");
      setRetryAt(undefined);
      setStatusNotice("");
      setPaused(false);
    }
  }, [tenantId, activeRunId]);

  const runAdvanceLoop = useCallback(
    async (initialRun: RunView, singleStep = false) => {
      const myLoop = loopIdRef.current + 1;
      loopIdRef.current = myLoop;
      pauseRequestedRef.current = false;
      setAdvancing(true);
      setPaused(false);
      setActionError("");
      setRetryAt(undefined);

      let current = initialRun;
      try {
        while (
          mountedRef.current &&
          loopIdRef.current === myLoop &&
          !pauseRequestedRef.current &&
          !isTerminalRunStatus(current.status) &&
          current.nextIndex < current.summary.total
        ) {
          const next = await onAdvanceRun(current.id, current.nextIndex);
          if (!mountedRef.current || loopIdRef.current !== myLoop) return;
          current = next;
          onRunUpdated(next);
          if (singleStep) {
            if (!isTerminalRunStatus(next.status)) {
              setPaused(true);
              setStatusNotice(`Đã chạy xong bước #${next.nextIndex}. Nhấn "Tiếp tục chạy" để chạy các câu còn lại.`);
            }
            break;
          }
          if (pauseRequestedRef.current && !isTerminalRunStatus(next.status)) {
            setPaused(true);
            setStatusNotice("Đã tạm dừng vòng lặp trên trình duyệt. Lần chạy vẫn được lưu ở trạng thái chờ để tiếp tục.");
            break;
          }
        }
      } catch (error) {
        if (!mountedRef.current || loopIdRef.current !== myLoop) return;
        const mapped = mapEvaluationError(error, "Không thể chạy bước đánh giá tiếp theo.");
        if (mapped.expired) onSessionExpired();
        setActionError(mapped.message);
        setRetryAt(mapped.retryAt);
      } finally {
        if (mountedRef.current && loopIdRef.current === myLoop) {
          setAdvancing(false);
          onRefreshRuns();
        }
      }
    },
    [onAdvanceRun, onRefreshRuns, onRunUpdated, onSessionExpired],
  );

  const handleStart = async () => {
    if (!selectedSet || selectedSet.questionCount === 0 || starting || advancing || cancelling) return;
    const startSetId = selectedSet.id;
    const startLoopToken = loopIdRef.current;
    setStarting(true);
    setActionError("");
    setRetryAt(undefined);
    setStatusNotice("");
    try {
      const target = `${selectedSet.id}:${selectedSet.revision}`;
      if (!startKeyRef.current || startKeyRef.current.target !== target) {
        startKeyRef.current = { target, key: createIdempotencyKey("eval-run") };
      }
      const createdRun = await onStartRun(selectedSet.id, selectedSet.revision, startKeyRef.current.key);
      startKeyRef.current = null;
      if (!mountedRef.current || loopIdRef.current !== startLoopToken || selectedSetIdRef.current !== startSetId) {
        if (mountedRef.current) setStarting(false);
        return;
      }
      // Record the newly started run before React flushes activeRunId so the scope effect does not cancel its loop.
      prevScopeRef.current = { tenantId, runId: createdRun.id };
      onRunUpdated(createdRun);
      onRefreshRuns();
      setStarting(false);
      await runAdvanceLoop(createdRun, false);
    } catch (error) {
      if (!mountedRef.current) return;
      const mapped = mapEvaluationError(error, "Không thể khởi tạo lần chạy đánh giá.");
      if (mapped.expired) onSessionExpired();
      setActionError(mapped.message);
      setRetryAt(mapped.retryAt);
      setStarting(false);
    }
  };

  const handlePause = () => {
    if (!advancing) return;
    pauseRequestedRef.current = true;
    setStatusNotice("Đang chờ hoàn tất câu hiện tại để tạm dừng an toàn…");
  };

  const handleCancel = async () => {
    if (!activeRun || cancelling || isTerminalRunStatus(activeRun.status)) return;
    loopIdRef.current += 1;
    pauseRequestedRef.current = true;
    setAdvancing(false);
    setCancelling(true);
    setActionError("");
    setRetryAt(undefined);
    try {
      const cancelled = await onCancelRun(activeRun.id);
      if (!mountedRef.current) return;
      onRunUpdated(cancelled);
      onRefreshRuns();
      setStatusNotice(
        "Đã hủy lần chạy. Các kết quả đến muộn sẽ bị chặn ghi nhận; lệnh gọi mô hình đã gửi trước đó có thể vẫn phát sinh chi phí.",
      );
    } catch (error) {
      if (!mountedRef.current) return;
      const mapped = mapEvaluationError(error, "Không thể hủy lần chạy đánh giá.");
      if (mapped.expired) onSessionExpired();
      setActionError(mapped.message);
      setRetryAt(mapped.retryAt);
    } finally {
      if (mountedRef.current) setCancelling(false);
    }
  };

  const handleExport = async (format: ExportFormat) => {
    if (!activeRun || exporting) return;
    setExporting(format);
    setActionError("");
    try {
      const result = await onExportRun(activeRun.id, format);
      if (!mountedRef.current) return;
      triggerBlobDownload(result.blob, result.filename);
      setStatusNotice(`Đã tải xuống báo cáo ${format.toUpperCase()} (${result.filename}).`);
    } catch (error) {
      if (!mountedRef.current) return;
      const mapped = mapEvaluationError(error, `Không thể xuất file ${format.toUpperCase()}.`);
      if (mapped.expired) onSessionExpired();
      setActionError(mapped.message);
      setRetryAt(mapped.retryAt);
    } finally {
      if (mountedRef.current) setExporting(null);
    }
  };

  const canResume =
    activeRun !== null &&
    !isTerminalRunStatus(activeRun.status) &&
    (activeRun.status === "queued" || activeRun.leaseExpired) &&
    !advancing &&
    !starting &&
    !cancelling;

  const canCancel = activeRun !== null && !isTerminalRunStatus(activeRun.status) && !cancelling;
  const isPartial =
    activeRun !== null &&
    (activeRun.summary.completed < activeRun.summary.total || activeRun.summary.technicalErrors > 0);

  return (
    <div className="eval-run-stack">
      <section className="evaluation-run-card" aria-label="Điều khiển chạy đánh giá">
        <div className="run-card-copy">
          <span className="run-card-icon">
            <Icon name="sparkles" size={20} />
          </span>
          <div>
            <span className="eyebrow">THỰC THI ĐÁNH GIÁ TRỰC TIẾP</span>
            <h2>{selectedSet ? selectedSet.name : activeRun ? activeRun.setName : "Chưa chọn bộ đánh giá"}</h2>
            <p>
              {selectedSet
                ? `${selectedSet.questionCount} câu hỏi · Rev ${selectedSet.revision}`
                : activeRun
                  ? `Lần chạy lịch sử · Rev ${activeRun.setRevision}`
                  : "Chọn một bộ đánh giá để khởi chạy hoặc xem kết quả."}
            </p>
          </div>
        </div>

        <div className="run-card-actions">
          {selectedSet && !disabledByRole && (
            <Button
              variant="primary"
              icon="sparkles"
              disabled={starting || advancing || cancelling || selectedSet.questionCount === 0}
              onClick={() => void handleStart()}
            >
              {starting ? "Đang khởi tạo…" : advancing ? "Đang chạy đánh giá…" : "Chạy đánh giá"}
            </Button>
          )}
          {advancing && (
            <Button variant="secondary" onClick={handlePause}>
              Tạm dừng
            </Button>
          )}
          {canResume && !disabledByRole && (
            <>
              <Button variant="primary" onClick={() => void runAdvanceLoop(activeRun, false)}>
                Tiếp tục chạy
              </Button>
              <Button variant="secondary" onClick={() => void runAdvanceLoop(activeRun, true)}>
                Chạy 1 câu
              </Button>
            </>
          )}
          {canCancel && !disabledByRole && (
            <Button variant="danger" disabled={cancelling} onClick={() => void handleCancel()}>
              {cancelling ? "Đang hủy…" : "Hủy lần chạy"}
            </Button>
          )}
        </div>
      </section>

      {actionError && (
        <div className="eval-form-alert" role="alert">
          <p>{actionError}</p>
          {retryAt && activeRun && !isTerminalRunStatus(activeRun.status) && !disabledByRole && (
            <RetryAction retryAt={retryAt} onRetry={() => runAdvanceLoop(activeRun, false)}>
              Thử tiếp tục
            </RetryAction>
          )}
        </div>
      )}

      {statusNotice && (
        <p className="live-notice" role="status">
          {statusNotice}
        </p>
      )}

      {loadingRun ? (
        <SectionCard title="Chi tiết lần chạy">
          <p role="status">Đang tải chi tiết lần chạy…</p>
        </SectionCard>
      ) : runError && !activeRun ? (
        <SectionCard title="Chi tiết lần chạy">
          <div className="eval-form-alert" role="alert">
            <p>{runError}</p>
            {onRetryRun && (
              <RetryAction retryAt={runErrorRetryAt} onRetry={async () => { onRetryRun(); }}>
                Thử lại
              </RetryAction>
            )}
          </div>
        </SectionCard>
      ) : !activeRun ? (
        <SectionCard title="Kết quả lần chạy">
          <EmptyState
            title="Chưa có lần chạy nào được chọn"
            description="Nhấn “Chạy đánh giá” để tạo bản chụp câu hỏi và thực thi từng câu qua pipeline thật, hoặc chọn một lần chạy từ lịch sử."
          />
        </SectionCard>
      ) : (
        <>
          <SectionCard
            title={`Lần chạy ${activeRun.id.slice(0, 14)}…`}
            subtitle={`Bộ: ${activeRun.setName} (rev ${activeRun.setRevision}) · Trạng thái: ${runStatusLabel(activeRun.status)} · ${activeRun.summary.completed}/${activeRun.summary.total} câu đã xử lý · ${activeRun.summary.technicalErrors} lỗi kỹ thuật`}
            action={
              <div className="eval-export-actions">
                <Button
                  variant="secondary"
                  icon="download"
                  disabled={exporting !== null}
                  onClick={() => void handleExport("csv")}
                >
                  {exporting === "csv" ? "Đang xuất CSV…" : "Xuất CSV"}
                </Button>
                <Button
                  variant="secondary"
                  icon="download"
                  disabled={exporting !== null}
                  onClick={() => void handleExport("json")}
                >
                  {exporting === "json" ? "Đang xuất JSON…" : "Xuất JSON"}
                </Button>
              </div>
            }
          >
            <div className="eval-progress-block" aria-live="polite">
              <div className="eval-progress-meta">
                <span className={`eval-run-badge eval-run-${activeRun.status}`}>
                  {runStatusLabel(activeRun.status)}
                </span>
                <strong>{Math.round(activeRun.progress)}%</strong>
              </div>
              <div
                className="eval-progress-track"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(activeRun.progress)}
                aria-label="Tiến độ chạy đánh giá"
              >
                <div className="eval-progress-fill" style={{ width: `${Math.min(100, Math.max(0, activeRun.progress))}%` }} />
              </div>
              {activeRun.leaseExpired && activeRun.status === "running" && (
                <p className="eval-warning-banner" role="status">
                  Phiên xử lý bước trước đã quá hạn lease. Nhấn &ldquo;Tiếp tục chạy&rdquo; để máy chủ ghi nhận bước gián đoạn và chuyển sang câu kế tiếp mà không gọi trùng mô hình.
                </p>
              )}
              {isPartial && (
                <p className="eval-warning-banner" role="status">
                  Kết quả chưa đầy đủ ({activeRun.summary.completed}/{activeRun.summary.total} câu hoàn tất
                  {activeRun.summary.technicalErrors > 0 ? `, ${activeRun.summary.technicalErrors} lỗi kỹ thuật` : ""}) — không đại diện cho toàn bộ bộ đánh giá.
                </p>
              )}
              {paused && !isTerminalRunStatus(activeRun.status) && (
                <p className="muted-copy">Đang tạm dừng tại câu #{activeRun.nextIndex + 1}.</p>
              )}
              {activeRun.status === "cancelled" && (
                <p className="muted-copy">
                  Lần chạy đã bị hủy; kết quả muộn sẽ bị chặn ghi nhận (không đảm bảo hủy chi phí cuộc gọi mô hình đã phát đi).
                </p>
              )}
            </div>

            <div className="stats-grid">
              <StatCard
                label="Recall @K"
                value={formatMetricValue(activeRun.summary.values.recall)}
                hint={`Đo ${activeRun.summary.measured.recall}/${activeRun.summary.total}`}
                icon="search"
                tone="blue"
              />
              <StatCard
                label="Độ phủ từ vựng (Token F1)"
                value={formatMetricValue(activeRun.summary.values.answerQuality)}
                hint={`Đo ${activeRun.summary.measured.answerQuality}/${activeRun.summary.total}`}
                icon="sparkles"
                tone="violet"
              />
              <StatCard
                label="Chính xác trích dẫn"
                value={formatMetricValue(activeRun.summary.values.citationAccuracy)}
                hint={`Đo ${activeRun.summary.measured.citationAccuracy}/${activeRun.summary.total}`}
                icon="file"
                tone="green"
              />
              <StatCard
                label="Chính xác từ chối"
                value={formatMetricValue(activeRun.summary.values.refusalAccuracy)}
                hint={`Đo ${activeRun.summary.measured.refusalAccuracy}/${activeRun.summary.total}`}
                icon="check"
                tone="amber"
              />
            </div>
            <p className="muted-copy eval-metric-footnote">
              Phiên bản chỉ số: <code>{activeRun.summary.metricVersion}</code> · Độ phủ từ vựng dùng{" "}
              <code>{activeRun.summary.answerQualityMethod}</code> (so khớp từ vựng, không phải đánh giá ngữ nghĩa bằng LLM);
              Recall dùng <code>{activeRun.summary.recallMethod}</code>. Chỉ số không đo được giữ nguyên là &ldquo;Chưa đo được&rdquo;.
            </p>
          </SectionCard>

          <SectionCard
            title="Chi tiết từng câu hỏi"
            subtitle={`${activeRun.cases.length} câu trong bản chụp cố định (Rev ${activeRun.setRevision})`}
          >
            <div className="table-scroll" role="region" aria-label="Bảng kết quả từng câu đánh giá" tabIndex={0}>
              <table className="data-table evaluation-table">
                <thead>
                  <tr>
                    <th>Câu hỏi &amp; Tham chiếu</th>
                    <th>Trạng thái</th>
                    <th>Câu trả lời &amp; Nguồn</th>
                    <th>Chỉ số</th>
                  </tr>
                </thead>
                <tbody>
                  {activeRun.cases.map((item, idx) => (
                    <tr key={item.question.id ?? `case-${idx}`}>
                      <td>
                        <div className="question-cell">
                          <strong>
                            #{idx + 1}. {item.question.question}
                          </strong>
                          <span>Tham chiếu: {item.question.referenceAnswer}</span>
                          {item.question.evidence && <small>Bằng chứng: {item.question.evidence}</small>}
                          <span
                            className={`answerable-badge ${item.question.answerable ? "answerable-yes" : "answerable-no"}`}
                          >
                            {item.question.answerable ? "Có thể trả lời" : "Cần từ chối"}
                          </span>
                        </div>
                      </td>
                      <td>
                        <div className="eval-case-status-cell">
                          <span className={`eval-case-badge eval-case-${item.status}`}>
                            {caseStatusLabel(item.status)}
                          </span>
                          {item.errorCode && <code className="eval-error-code">{item.errorCode}</code>}
                          {item.latencyMs !== undefined && <small>{item.latencyMs} ms</small>}
                        </div>
                      </td>
                      <td>
                        <div className="eval-answer-cell">
                          {item.answer ? <p>{item.answer}</p> : <span className="muted-copy">Chưa có câu trả lời</span>}
                          {((item.citations && item.citations.length > 0) ||
                            (item.retrievedSources && item.retrievedSources.length > 0)) && (
                            <details className="eval-sources-details">
                              <summary>
                                Nguồn trích dẫn ({item.citations?.length ?? 0}) · Truy xuất ({item.retrievedSources?.length ?? 0})
                              </summary>
                              {item.citations && item.citations.length > 0 && (
                                <ul className="eval-source-list">
                                  {item.citations.map((src, cIdx) => (
                                    <li key={`cit-${cIdx}`}>
                                      Trích dẫn: {src.documentName} ({src.documentId} / {src.chunkId}
                                      {src.pageFrom !== null ? ` · trang ${src.pageFrom}` : ""})
                                    </li>
                                  ))}
                                </ul>
                              )}
                              {item.retrievedSources && item.retrievedSources.length > 0 && (
                                <ul className="eval-source-list">
                                  {item.retrievedSources.map((src, rIdx) => (
                                    <li key={`ret-${rIdx}`}>
                                      Truy xuất: {src.documentName} ({src.documentId} / {src.chunkId})
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </details>
                          )}
                        </div>
                      </td>
                      <td>
                        {!item.metrics ? (
                          <span className="muted-copy">Chưa chạy</span>
                        ) : (
                          <dl className="eval-case-metrics">
                            <div>
                              <dt>Recall</dt>
                              <dd>{formatMetricValue(item.metrics.values.recall)}</dd>
                            </div>
                            <div>
                              <dt>Token F1</dt>
                              <dd>{formatMetricValue(item.metrics.values.answerQuality)}</dd>
                            </div>
                            <div>
                              <dt>Trích dẫn</dt>
                              <dd>{formatMetricValue(item.metrics.values.citationAccuracy)}</dd>
                            </div>
                            <div>
                              <dt>Từ chối</dt>
                              <dd>{formatMetricValue(item.metrics.values.refusalAccuracy)}</dd>
                            </div>
                            {Object.keys(item.metrics.reasons).length > 0 && (
                              <div className="eval-metric-reasons">
                                <dt>Lý do chưa đo</dt>
                                <dd>
                                  {Object.entries(item.metrics.reasons)
                                    .map(([metric, reason]) => `${metric}: ${reason}`)
                                    .join("; ")}
                                </dd>
                              </div>
                            )}
                          </dl>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SectionCard>
        </>
      )}
    </div>
  );
}
