import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import type { DocumentStatus } from "../../../shared/domain/types";
import { statusLabels } from "../../../shared/domain/documentStatus";
import { Button, EmptyState, PageHeading, SearchInput, SelectField, StatusBadge } from "../../../shared/ui/Primitives";
import { workspaceApi } from "../../workspace/api/workspaceApi";
import type { CourseSummary, DocumentFilters, DocumentReference, Scope } from "../../workspace/api/workspaceApi.types";
import { ReadError } from "../../workspace/components/ReadError";
import { formatBytes, formatInstant, isProcessing, readOptions, usePageVisible, workspaceKey } from "../../workspace/model/readQueries";
import { DocumentDetails } from "../components/DocumentDetails";

export function LiveDocumentsPage({ scope, courses, selected, canManage = false, onSelect }: { scope: Scope; courses: CourseSummary[]; selected: DocumentReference | null; canManage?: boolean; onSelect: (document: DocumentReference | null) => void }) {
  const [draft, setDraft] = useState("");
  const [filters, setFilters] = useState<DocumentFilters>({ q: "", status: "", page: 1, pageSize: 20 });
  const visible = usePageVisible();
  const query = useQuery({ ...readOptions, queryKey: workspaceKey(scope, "documents", filters),
    queryFn: ({ signal }) => workspaceApi.documents(scope, filters, signal),
    refetchInterval: q => visible && !selected && q.state.status === "success" && q.state.data?.items.some(item => isProcessing(item.uiStatus)) ? 5000 : false,
    refetchIntervalInBackground: false,
  });
  const update = (values: Partial<DocumentFilters>) => { onSelect(null); setFilters(current => ({ ...current, ...values, page: 1 })); };
  const search = (event: FormEvent) => { event.preventDefault(); update({ q: draft.trim() }); };
  const data = query.data;
  return <div className="page-stack">
    <PageHeading title="Tài liệu" description="Tra cứu và theo dõi tài liệu học tập được phép truy cập." action={<Button icon="refresh" disabled={query.isFetching || query.isError} onClick={() => void query.refetch()}>Làm mới danh sách</Button>} />
    <section className="panel">
      <div className="documents-toolbar live-filters">
        <form className="live-search" onSubmit={search} role="search" aria-label="Tìm tài liệu"><SearchInput aria-label="Tìm theo tên tài liệu" placeholder="Tìm theo tên tài liệu…" maxLength={100} value={draft} onChange={event => setDraft(event.target.value)} /><Button type="submit">Tìm kiếm</Button></form>
        <SelectField aria-label="Lọc theo trạng thái" value={filters.status} onChange={event => update({ status: event.target.value as DocumentStatus | "" })}><option value="">Tất cả trạng thái</option>{Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</SelectField>
        <Button onClick={() => { setDraft(""); update({ q: "", status: "" }); }}>Xóa bộ lọc</Button>
      </div>
      {query.isError ? <ReadError error={query.error} onRetry={() => void query.refetch()} /> : query.isPending ? <p className="live-loading" role="status">Đang tải tài liệu…</p> : data && <>
        {data.items.length === 0 ? <EmptyState title="Không tìm thấy tài liệu" description={data.total ? "Trang này không còn kết quả. Hãy về trang đầu hoặc thay đổi bộ lọc." : "Thử thay đổi từ khóa hoặc bộ lọc để xem kết quả khác."} /> : <div className="table-scroll" role="region" aria-label="Bảng tài liệu, có thể cuộn ngang" tabIndex={0}>
          <table className="data-table documents-table"><thead><tr><th>Tài liệu</th><th>Môn học</th><th>Kích thước</th><th>Trạng thái</th><th>Ngày tải lên</th><th><span className="sr-only">Chi tiết</span></th></tr></thead>
            <tbody>{data.items.map(item => <tr key={item.id}><td><div className="document-name-cell"><div><strong>{item.fileName}</strong><span>{item.pageCount === null ? "Chưa có số trang" : `${item.pageCount} trang`}</span></div></div></td><td>{courses.find(course => course.id === item.courseId)?.name ?? "Môn học được phép"}</td><td>{formatBytes(item.byteSize)}</td><td><StatusBadge status={item.uiStatus} /></td><td>{formatInstant(item.createdAt)}</td><td><Button variant="ghost" icon="eye" aria-label={`Xem ${item.fileName}`} onClick={() => onSelect({ id: item.id, courseId: item.courseId })}>Chi tiết</Button></td></tr>)}</tbody>
          </table>
        </div>}
        <div className="pagination"><span>{data.total} kết quả · Trang {data.page} / {Math.max(1, data.totalPages)}</span><div className="pagination-controls"><Button aria-label="Trang trước" disabled={!data.hasPreviousPage} onClick={() => setFilters(current => ({ ...current, page: current.page - 1 }))}>Trước</Button><Button aria-label="Trang sau" disabled={!data.hasNextPage || filters.page >= 10000} onClick={() => setFilters(current => ({ ...current, page: current.page + 1 }))}>Sau</Button>{!data.items.length && filters.page > 1 && <Button onClick={() => setFilters(current => ({ ...current, page: 1 }))}>Về trang đầu</Button>}</div></div>
      </>}
    </section>
    {selected && <DocumentDetails key={`${selected.courseId}/${selected.id}`} scope={scope} reference={selected} canManage={canManage} onClose={() => onSelect(null)} />}
  </div>;
}
