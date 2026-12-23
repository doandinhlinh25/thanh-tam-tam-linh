import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Icon, type IconName } from "../../../shared/ui/Icon";
import { pathWithTenant } from "../../workspace/model/tenantScope";
import { activityAuditPath, aiUsageEnabled, aiUsagePath, conversationLibraryPath, personalPath } from "../../workspace/config/workspaceConfig";
import { aiUsageApi } from "../../aiUsage/api/aiUsageApi";
import { utcPresetRange } from "../../aiUsage/model/filters";
import { DailyBarChart, fillDays, SegmentBar, type Segment } from "../components/OverviewCharts";
import { Button, EmptyState, PageHeading, SectionCard, StatCard, StatusBadge } from "../../../shared/ui/Primitives";
import { statusLabels } from "../../../shared/domain/documentStatus";
import { workspaceApi } from "../../workspace/api/workspaceApi";
import type { DocumentReference, Scope } from "../../workspace/api/workspaceApi.types";
import { ReadError } from "../../workspace/components/ReadError";
import { formatInstant, readOptions, workspaceKey } from "../../workspace/model/readQueries";

const shortcuts: { path: string; label: string; hint: string; icon: IconName; managers?: true }[] = [
  { path: "/workspace/documents", label: "Tài liệu môn học", hint: "Tải lên và theo dõi xử lý", icon: "file" },
  { path: "/admin/evaluation", label: "Đánh giá AI", hint: "Chạy bộ câu hỏi kiểm thử", icon: "sparkles" },
  { path: aiUsagePath, label: "Báo cáo AI", hint: "Lượt dùng và hạn mức", icon: "trend" },
  { path: activityAuditPath, label: "Nhật ký hoạt động", hint: "Ai đã thay đổi gì", icon: "clock", managers: true },
  { path: conversationLibraryPath, label: "Lịch sử hội thoại", hint: "Xem lại câu hỏi đã đặt", icon: "feedback" },
  { path: personalPath, label: "Tài liệu cá nhân", hint: "Tệp chỉ mình bạn thấy", icon: "course" },
];

export function LiveOverviewPage({ scope, onOpen, canManage = false }: { scope: Scope; onOpen: (document: DocumentReference) => void; canManage?: boolean }) {
  const query = useQuery({ ...readOptions, queryKey: workspaceKey(scope, "dashboard"), queryFn: ({ signal }) => workspaceApi.dashboard(scope, signal) });
  const data = query.data;
  const usageEnabled = aiUsageEnabled();
  const range = utcPresetRange(30);
  const usage = useQuery({
    ...readOptions,
    enabled: usageEnabled,
    queryKey: workspaceKey(scope, "overview-ai-usage", range.from),
    queryFn: ({ signal }) => aiUsageApi.report(scope.tenantId, { ...range, courseId: scope.courseId, groupBy: "day", page: 1, pageSize: 100 }, signal),
  });
  const usagePoints = usage.data ? fillDays(range.from, range.to, new Map(usage.data.items.filter(item => item.day).map(item => [item.day as string, item.requestCount]))) : [];
  return <div className="page-stack">
    <PageHeading title="Tổng quan" description="Hoạt động trong phạm vi tổ chức và môn học đã chọn." action={<Button icon="refresh" disabled={query.isFetching || query.isError} onClick={() => void query.refetch()}>Làm mới báo cáo</Button>} />
    <nav className="live-shortcuts" aria-label="Truy cập nhanh">
      {shortcuts.filter(item => canManage || !item.managers).map(item => <Link key={item.path} to={pathWithTenant(item.path, scope.tenantId)}>
        <span className="live-shortcut-icon"><Icon name={item.icon} size={20} /></span>
        <span><strong>{item.label}</strong><small>{item.hint}</small></span>
      </Link>)}
    </nav>
    {query.isError ? <ReadError error={query.error} onRetry={() => void query.refetch()} /> : !data ? <p role="status">Đang tải báo cáo…</p> : <>
      <p className="muted-copy">Cập nhật lúc {formatInstant(data.asOf)}</p>
      {data.partial && <p className="live-notice" role="status">Báo cáo chưa đầy đủ. Một số nguồn dữ liệu tạm thời chưa khả dụng.</p>}
      <div className="stats-grid">
        <StatCard label="Tổng tài liệu" value={data.documents.available ? String(data.documents.values.total) : "Chưa có dữ liệu"} hint="" icon="file" tone="violet" />
        <StatCard label="Môn học" value={String(data.courses)} hint="" icon="course" tone="blue" />
        <StatCard label="Thành viên" value={data.members === null ? "Chưa có dữ liệu" : String(data.members)} hint="" icon="users" tone="green" />
        <StatCard label="Feedback" value={data.feedback.available ? String(data.feedback.values.total) : "Chưa có dữ liệu"} hint="" icon="feedback" tone="amber" />
      </div>
      {usageEnabled && <SectionCard title="Lượt hỏi AI 30 ngày qua">
        {usage.isError ? <ReadError error={usage.error} onRetry={() => void usage.refetch()} /> : !usage.data ? <p role="status" className="muted-copy">Đang tải số liệu…</p> : <DailyBarChart points={usagePoints} unit="lượt hỏi" caption="Theo ngày (UTC), trong phạm vi bạn được xem" />}
      </SectionCard>}
      <div className="overview-grid">
        <SectionCard title="Trạng thái tài liệu">
          {data.documents.available ? <SegmentBar label="Trạng thái tài liệu" segments={documentSegments(data.documents.values.byStatus)} /> : <p className="muted-copy">Nguồn tài liệu tạm thời chưa khả dụng.</p>}
        </SectionCard>
        <SectionCard title="Phản hồi học tập">{data.feedback.available ? <SegmentBar label="Phản hồi học tập" segments={[
          { key: "positive", label: "Hữu ích", value: data.feedback.values.positive, tone: "good" },
          { key: "negative", label: "Chưa tốt", value: data.feedback.values.negative, tone: "critical" },
        ]} /> : <p className="muted-copy">Nguồn phản hồi tạm thời chưa khả dụng.</p>}</SectionCard>
      </div>
      <SectionCard title="Tài liệu gần đây">
        {!data.documents.available ? <p className="muted-copy">Chưa tải được tài liệu gần đây.</p> : data.documents.values.recentDocuments.length === 0 ? <EmptyState title="Chưa có tài liệu" description="Không có tài liệu trong phạm vi được chọn." /> : <ul className="live-recent-documents">{data.documents.values.recentDocuments.map(item => <li key={item.id}><Button variant="ghost" onClick={() => onOpen({ id: item.id, courseId: item.courseId })}>{item.fileName}</Button><StatusBadge status={item.uiStatus} /><span>{formatInstant(item.createdAt)}</span></li>)}</ul>}
      </SectionCard>
      <SectionCard title="Đánh giá AI"><p className="muted-copy">Chưa có dữ liệu đánh giá AI.</p></SectionCard>
    </>}
  </div>;
}

function documentSegments(byStatus: Record<string, number>): Segment[] {
  const tones: Record<string, Segment["tone"]> = { completed: "good", processing: "warning", pending: "neutral", failed: "critical" };
  return (["completed", "processing", "pending", "failed"] as const).map(status => ({
    key: status, label: statusLabels[status], value: byStatus[status] ?? 0, tone: tones[status],
  }));
}
