import { StatCard } from "../../../shared/ui/Primitives";
import type { AiUsageMetrics } from "../api/aiUsageApi.types";

const formatNumber = (n: number) => n.toLocaleString("vi-VN");

export function UsageTotals({ totals, from, to }: { totals: AiUsageMetrics; from: string; to: string }) {
  const hasQualityNotes = totals.invalidTokenRecordCount > 0 || totals.modelUnavailableRequests > 0;

  return (
    <section className="ai-usage-totals" aria-label="Tổng hợp toàn khoảng lọc">
      <p className="muted-copy">
        Tổng hợp trên toàn bộ cửa sổ lọc UTC <strong>{from}</strong> → <strong>{to}</strong> (không gồm ngày kết thúc), không chỉ riêng trang hiện tại.
      </p>
      <div className="stats-grid">
        <StatCard label="Tổng lượt phản hồi" value={formatNumber(totals.requestCount)} hint="Phản hồi trợ lý đã lưu" icon="sparkles" tone="violet" />
        <StatCard label="Số lần gọi LLM" value={formatNumber(totals.llmCallCount)} hint="Tách riêng phản hồi không gọi LLM" icon="overview" tone="blue" />
        <StatCard label="Prompt tokens" value={formatNumber(totals.promptTokens)} hint="Chỉ cộng bản ghi hợp lệ" icon="file" tone="green" />
        <StatCard label="Completion tokens" value={formatNumber(totals.completionTokens)} hint="Chỉ cộng bản ghi hợp lệ" icon="feedback" tone="amber" />
        <StatCard label="Tổng tokens" value={formatNumber(totals.totalTokens)} hint="Theo trường totalTokens đã ghi" icon="course" tone="violet" />
      </div>
      {hasQualityNotes && (
        <div className="ai-usage-quality-notice" role="status">
          <strong>Lưu ý chất lượng dữ liệu:</strong>{" "}
          {totals.invalidTokenRecordCount > 0 && (
            <span>Có {formatNumber(totals.invalidTokenRecordCount)} bản ghi thiếu hoặc có giá trị token không hợp lệ (được tính là 0). </span>
          )}
          {totals.modelUnavailableRequests > 0 && (
            <span>Có {formatNumber(totals.modelUnavailableRequests)} lượt phản hồi không ghi nhận được tên model.</span>
          )}
        </div>
      )}
    </section>
  );
}
