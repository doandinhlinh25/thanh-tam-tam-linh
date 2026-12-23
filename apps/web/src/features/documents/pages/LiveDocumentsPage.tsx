import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { DocumentStatus } from "../../../shared/domain/types";
import { statusLabels } from "../../../shared/domain/documentStatus";
import { Button, EmptyState, LoadingSkeleton, SearchInput, SelectField, StatusBadge } from "../../../shared/ui/Primitives";
import { workspaceApi } from "../../workspace/api/workspaceApi";
import type { CourseSummary, DocumentFilters, DocumentReference, Scope } from "../../workspace/api/workspaceApi.types";
import { courseDocumentWritesEnabled } from "../../workspace/config/workspaceConfig";
import { ReadError } from "../../workspace/components/ReadError";
import { formatBytes, formatInstant, isProcessing, readOptions, usePageVisible, workspaceKey } from "../../workspace/model/readQueries";
import { CourseUploadPanel } from "../components/CourseUploadPanel";
import { DocumentsHeader, UPLOAD_PARAM } from "../components/DocumentsHub";
import { DocumentDetails } from "../components/DocumentDetails";

export function LiveDocumentsPage({
  scope,
  courses,
  canUpload = false,
  canManage = canUpload,
  selected,
  onSelect,
  courseFilter,
}: {
  scope: Scope;
  courses: CourseSummary[];
  canUpload?: boolean;
  canManage?: boolean;
  selected: DocumentReference | null;
  onSelect: (document: DocumentReference | null) => void;
  /** Course picker shown under the tabs. */
  courseFilter?: ReactNode;
}) {
  const client = useQueryClient();
  const [draft, setDraft] = useState("");
  const [filters, setFilters] = useState<DocumentFilters>({ q: "", status: "", page: 1, pageSize: 20 });
  const [uploadOpen, setUploadOpen] = useState(false);
  const visible = usePageVisible();
  const showUpload = courseDocumentWritesEnabled() && canUpload;
  const [params, setParams] = useSearchParams();
  useEffect(() => {
    if (params.get(UPLOAD_PARAM) === null) return;
    if (showUpload) setUploadOpen(true);
    setParams(current => { const next = new URLSearchParams(current); next.delete(UPLOAD_PARAM); return next; }, { replace: true });
  }, [params, setParams, showUpload]);
  const query = useQuery({ ...readOptions, queryKey: workspaceKey(scope, "documents", filters),
    queryFn: ({ signal }) => workspaceApi.documents(scope, filters, signal),
    refetchInterval: q => visible && !selected && q.state.status === "success" && q.state.data?.items.some(item => isProcessing(item.uiStatus)) ? 5000 : false,
    refetchIntervalInBackground: false,
  });
  const update = (values: Partial<DocumentFilters>) => { onSelect(null); setFilters(current => ({ ...current, ...values, page: 1 })); };
  const search = (event: FormEvent) => { event.preventDefault(); update({ q: draft.trim() }); };
  const invalidateWorkspace = () => {
    void client.invalidateQueries({
      predicate: q => q.queryKey[0] === "workspace" && q.queryKey[1] === scope.userId && q.queryKey[2] === scope.tenantId && ["documents", "dashboard"].includes(String(q.queryKey[4])),
    });
  };
  const data = query.data;
  return <div className="page-stack">
    <DocumentsHeader active="course" tenantId={scope.tenantId} canUploadCourse={canUpload}
      onUploadHere={() => setUploadOpen(true)}
      actions={<Button icon="refresh" aria-label="Làm mới danh sách" disabled={query.isFetching || query.isError} onClick={() => void query.refetch()}>Làm mới</Button>} />
    {courseFilter}
    {showUpload && uploadOpen && (
      <CourseUploadPanel
        scope={scope}
        courses={courses}
        onUploaded={() => { invalidateWorkspace(); void query.refetch(); }}
        onInspect={ref => onSelect(ref)}
        onClose={() => setUploadOpen(false)}
      />
    )}
    <section className="panel">
      <div className="documents-toolbar live-filters">
        <form className="live-search" onSubmit={search} role="search" aria-label="Tìm tài liệu"><SearchInput aria-label="Tìm theo tên tài liệu" placeholder="Tìm theo tên tài liệu…" maxLength={100} value={draft} onChange={event => setDraft(event.target.value)} /><Button type="submit">Tìm kiếm</Button></form>
        <SelectField aria-label="Lọc theo trạng thái" value={filters.status} onChange={event => update({ status: event.target.value as DocumentStatus | "" })}><option value="">Tất cả trạng thái</option>{Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</SelectField>
        <Button onClick={() => { setDraft(""); update({ q: "", status: "" }); }}>Xóa bộ lọc</Button>
      </div>
      {query.isError ? <ReadError error={query.error} onRetry={() => void query.refetch()} /> : query.isPending ? <LoadingSkeleton label="Đang tải tài liệu…" lines={4} /> : data && <>
        {data.items.length === 0 ? <EmptyState title="Không tìm thấy tài liệu" description={data.total ? "Trang này không còn kết quả. Hãy về trang đầu hoặc thay đổi bộ lọc." : "Thử thay đổi từ khóa hoặc bộ lọc để xem kết quả khác."} /> : <div className="table-scroll" role="region" aria-label="Bảng tài liệu, có thể cuộn ngang" tabIndex={0}>
          <table className="data-table documents-table"><thead><tr><th>Tài liệu</th><th>Môn học</th><th>Kích thước</th><th>Trạng thái</th><th>Ngày tải lên</th><th><span className="sr-only">Chi tiết</span></th></tr></thead>
            <tbody>{data.items.map(item => <tr key={item.id}><td><div className="document-name-cell"><div><strong>{item.fileName}</strong>{item.pageCount !== null && <span>{item.pageCount} trang</span>}</div></div></td><td>{courses.find(course => course.id === item.courseId)?.name ?? "Môn học được phép"}</td><td>{formatBytes(item.byteSize)}</td><td><StatusBadge status={item.uiStatus} /></td><td>{formatInstant(item.createdAt)}</td><td><Button variant="ghost" icon="eye" aria-label={`Xem ${item.fileName}`} onClick={() => onSelect({ id: item.id, courseId: item.courseId })}>Xem chi tiết</Button></td></tr>)}</tbody>
          </table>
        </div>}
        <div className="pagination"><span>{data.total} kết quả · Trang {data.page} / {Math.max(1, data.totalPages)}</span><div className="pagination-controls"><Button aria-label="Trang trước" disabled={!data.hasPreviousPage} onClick={() => setFilters(current => ({ ...current, page: current.page - 1 }))}>Trước</Button><Button aria-label="Trang sau" disabled={!data.hasNextPage || filters.page >= 10000} onClick={() => setFilters(current => ({ ...current, page: current.page + 1 }))}>Sau</Button>{!data.items.length && filters.page > 1 && <Button onClick={() => setFilters(current => ({ ...current, page: 1 }))}>Về trang đầu</Button>}</div></div>
      </>}
    </section>
    {selected && <DocumentDetails key={`${selected.courseId}/${selected.id}`} scope={scope} reference={selected} canManage={canManage} onClose={() => onSelect(null)} />}
  </div>;
}
