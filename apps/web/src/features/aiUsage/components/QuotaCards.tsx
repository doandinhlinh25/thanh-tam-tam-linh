import { SectionCard } from "../../../shared/ui/Primitives";
import { formatInstant } from "../../workspace/model/readQueries";
import type { AiUsageQuota } from "../api/aiUsageApi.types";

const formatNumber = (n: number) => n.toLocaleString("vi-VN");

export function QuotaCards({ quota }: { quota: AiUsageQuota | null }) {
  if (quota === null) {
    return (
      <section className="panel ai-usage-lecturer-note" aria-label="Phạm vi hạn mức">
        <p>
          Báo cáo chỉ bao gồm các môn học bạn được phân công. Hạn mức sử dụng AI toàn tổ chức chỉ hiển thị cho Chủ sở hữu và Quản trị viên.
        </p>
      </section>
    );
  }

  const { chatRuntime, tenantReservations } = quota;
  const runtimeDisabled = !chatRuntime.enabled || chatRuntime.limit === null || chatRuntime.remaining === null;

  return (
    <section className="ai-usage-quota-section" aria-label="Hạn mức AI hiện tại của tổ chức">
      <p className="muted-copy ai-usage-quota-disclaimer">
        Hạn mức dưới đây áp dụng toàn tổ chức. Bộ đếm Chat runtime tính theo ngày UTC <strong>{quota.day}</strong> (đặt lại lúc {formatInstant(quota.resetAt)}); hạn mức của tổ chức ghi rõ ngày áp dụng riêng. Cả hai độc lập với bộ lọc ngày/môn học/model của báo cáo. Hai sổ hạn mức hoạt động tách biệt — không cộng hoặc trừ gộp với nhau.
      </p>
      <div className="ai-usage-quota-grid">
        <SectionCard title="Chat runtime quota">
          <p className="ai-usage-ledger-tag">Nguồn: <code>{chatRuntime.source}</code></p>
          <dl className="live-metrics">
            <div>
              <dt>Trạng thái bộ giới hạn</dt>
              <dd>{runtimeDisabled ? "Không giới hạn (đã tắt bộ giới hạn)" : "Đang bật"}</dd>
            </div>
            <div>
              <dt>Đã dùng hôm nay (UTC)</dt>
              <dd>{formatNumber(chatRuntime.used)}</dd>
            </div>
            <div>
              <dt>Giới hạn ngày</dt>
              <dd>{chatRuntime.limit === null ? "Không giới hạn (đã tắt)" : formatNumber(chatRuntime.limit)}</dd>
            </div>
            <div>
              <dt>Còn lại</dt>
              <dd>{chatRuntime.remaining === null ? "Không áp dụng" : formatNumber(chatRuntime.remaining)}</dd>
            </div>
          </dl>
        </SectionCard>

        <SectionCard title="Tenant reservation quota">
          <p className="ai-usage-ledger-tag">
            Nguồn: <code>{tenantReservations?.source ?? "tenant.chat_quota_daily"}</code>
          </p>
          {tenantReservations === null ? (
            <p className="muted-copy">Chưa có dữ liệu hạn mức đặt chỗ cho tổ chức này.</p>
          ) : (
            <dl className="live-metrics">
              <div>
                <dt>{tenantReservations.source === "tenant.chat_quota_daily" ? "Ngày áp dụng (giờ Việt Nam)" : "Ngày áp dụng (UTC)"}</dt>
                <dd>{tenantReservations.day}</dd>
              </div>
              <div>
                <dt>Đã đặt chỗ</dt>
                <dd>{formatNumber(tenantReservations.consumed)}</dd>
              </div>
              <div>
                <dt>Giới hạn ngày</dt>
                <dd>{formatNumber(tenantReservations.limit)}</dd>
              </div>
              <div>
                <dt>Còn lại</dt>
                <dd>{formatNumber(tenantReservations.remaining)}</dd>
              </div>
              {tenantReservations.source === "tenant.chat_quota_daily" && (
                <div>
                  <dt>Đặt lại lúc</dt>
                  <dd>{formatInstant(tenantReservations.resetAt)}</dd>
                </div>
              )}
              <div>
                <dt>Cập nhật lúc</dt>
                <dd>{formatInstant(tenantReservations.asOf)}</dd>
              </div>
            </dl>
          )}
        </SectionCard>
      </div>
    </section>
  );
}
