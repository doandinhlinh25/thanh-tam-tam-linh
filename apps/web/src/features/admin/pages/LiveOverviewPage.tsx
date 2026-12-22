import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Icon, type IconName } from "../../../shared/ui/Icon";
import { pathWithTenant } from "../../workspace/model/tenantScope";
import { activityAuditPath, aiUsagePath, conversationLibraryPath, personalPath } from "../../workspace/config/workspaceConfig";
import { Button, EmptyState, PageHeading, SectionCard, StatCard, StatusBadge } from "../../../shared/ui/Primitives";
import { statusLabels } from "../../../shared/domain/documentStatus";
import { workspaceApi } from "../../workspace/api/workspaceApi";
import type { DocumentReference, Scope } from "../../workspace/api/workspaceApi.types";
import { ReadError } from "../../workspace/components/ReadError";
import { formatInstant, readOptions, workspaceKey } from "../../workspace/model/readQueries";

const shortcuts: { path: string; label: string; hint: string; icon: IconName }[] = [
  { path: "/workspace/documents", label: "Tài liệu môn học", hint: "Tải lên và theo dõi xử lý", icon: "file" },
  { path: "/admin/evaluation", label: "Đánh giá AI", hint: "Chạy bộ câu hỏi kiểm thử", icon: "sparkles" },
  { path: aiUsagePath, label: "Báo cáo AI", hint: "Lượt dùng và hạn mức", icon: "trend" },
  { path: activityAuditPath, label: "Nhật ký hoạt động", hint: "Ai đã thay đổi gì", icon: "clock" },
  { path: conversationLibraryPath, label: "Lịch sử hội thoại", hint: "Xem lại câu hỏi đã đặt", icon: "feedback" },
  { path: personalPath, label: "Tài liệu cá nhân", hint: "Tệp chỉ mình bạn thấy", icon: "course" },
];

export function LiveOverviewPage({ scope, onOpen }: { scope: Scope; onOpen: (document: DocumentReference) => void }) {
  const query = useQuery({ ...readOptions, queryKey: workspaceKey(scope, "dashboard"), queryFn: ({ signal }) => workspaceApi.dashboard(scope, signal) });
  const data = query.data;
  return <div className="page-stack">
    <PageHeading title="Tổng quan" description="Hoạt động trong phạm vi tổ chức và môn học đã chọn." action={<Button icon="refresh" disabled={query.isFetching || query.isError} onClick={() => void query.refetch()}>Làm mới báo cáo</Button>} />
    <nav className="live-shortcuts" aria-label="Truy cập nhanh">
      {shortcuts.map(item => <Link key={item.path} to={pathWithTenant(item.path, scope.tenantId)}>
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
      <div className="overview-grid">
        <SectionCard title="Trạng thái tài liệu">
          {data.documents.available ? <dl className="live-metrics">{Object.entries(data.documents.values.byStatus).map(([status, value]) => <div key={status}><dt>{statusLabels[status as keyof typeof statusLabels]}</dt><dd>{value}</dd></div>)}</dl> : <p className="muted-copy">Nguồn tài liệu tạm thời chưa khả dụng.</p>}
        </SectionCard>
        <SectionCard title="Phản hồi học tập">{data.feedback.available ? <dl className="live-metrics"><div><dt>Tích cực</dt><dd>{data.feedback.values.positive}</dd></div><div><dt>Chưa tốt</dt><dd>{data.feedback.values.negative}</dd></div><div><dt>Tỷ lệ tích cực</dt><dd>{data.feedback.values.positiveRate === null ? "Chưa có dữ liệu" : `${Math.round(data.feedback.values.positiveRate * 100)}%`}</dd></div></dl> : <p className="muted-copy">Nguồn phản hồi tạm thời chưa khả dụng.</p>}</SectionCard>
      </div>
      <SectionCard title="Tài liệu gần đây">
        {!data.documents.available ? <p className="muted-copy">Chưa tải được tài liệu gần đây.</p> : data.documents.values.recentDocuments.length === 0 ? <EmptyState title="Chưa có tài liệu" description="Không có tài liệu trong phạm vi được chọn." /> : <ul className="live-recent-documents">{data.documents.values.recentDocuments.map(item => <li key={item.id}><Button variant="ghost" onClick={() => onOpen({ id: item.id, courseId: item.courseId })}>{item.fileName}</Button><StatusBadge status={item.uiStatus} /><span>{formatInstant(item.createdAt)}</span></li>)}</ul>}
      </SectionCard>
      <SectionCard title="Đánh giá AI"><p className="muted-copy">Chưa có dữ liệu đánh giá AI.</p></SectionCard>
    </>}
  </div>;
}
