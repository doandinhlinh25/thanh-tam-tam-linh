import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "../../../shared/api/apiError";
import { Button, EmptyState, Modal, SearchInput, SelectField } from "../../../shared/ui/Primitives";
import { Icon } from "../../../shared/ui/Icon";
import { statusLabels } from "../../../shared/domain/documentStatus";
import { useAuthSession } from "../../auth/model/AuthSessionProvider";
import type { CourseSummary, TenantSummary } from "../../workspace/api/workspaceApi.types";
import { ReadError } from "../../workspace/components/ReadError";
import { formatBytes, formatInstant, readOptions } from "../../workspace/model/readQueries";
import { createPersonalApi } from "../api/personalApi";
import type { Filters, PersonalDocument } from "../api/personalDocument";
import { newLibrary, stateLabel, type LibraryMemory, type Removal, type Selection } from "../model/library";
import { CourseLabel, useLabelCourses } from "../components/CourseLabel";
import { DocumentsHeader, UPLOAD_PARAM } from "../../documents/components/DocumentsHub";
import { useSearchParams } from "react-router-dom";
import { PersonalDetails } from "../components/PersonalDetails";
import { RemovalNotice } from "../components/RemovalNotice";
import { UploadForm } from "../components/UploadForm";
import "./personalDocuments.css";

interface Props {
  userId: string;
  tenant: TenantSummary;
  tenantPage: number;
  memory?: LibraryMemory;
  remember: (memory?: LibraryMemory) => void;
  onDenied: (message: string) => void;
}
const initial: Filters = { page: 1, q: "", status: "" };

export default function PersonalDocumentsPage({ userId, tenant, tenantPage, memory, remember, onDenied }: Props) {
  const { session } = useAuthSession();
  const [closed, setClosed] = useState(false);
  const [api] = useState(() => createPersonalApi(tenant.id, {}, error => {
    if (error.errorCode === "CSRF_INVALID") { session.revalidate(); return; }
    remember(undefined);
    if (error.status === 401) {
      onDenied("Phiên đăng nhập đã được kiểm tra lại. Hãy chọn tổ chức để tiếp tục.");
      session.revalidate();
    }
    else if (error.errorCode === "FEATURE_DISABLED") setClosed(true);
    else onDenied("Không còn quyền truy cập thư viện. Hãy chọn lại tổ chức.");
  }));
  if (closed) return <p role="alert">Thư viện cá nhân đang đóng. Vui lòng thử lại sau.</p>;
  const saved = memory?.tenantId === tenant.id && memory.userId === userId ? memory : newLibrary(userId, tenant.id, tenantPage);
  return <Library api={api} saved={saved} remember={remember} tenant={tenant} onDenied={onDenied} />;
}

function Library({ api, saved, remember, tenant, onDenied }: Pick<Props, "remember" | "tenant" | "onDenied"> & {
  api: ReturnType<typeof createPersonalApi>; saved: LibraryMemory;
}) {
  const { session } = useAuthSession();
  // Any pending checks belonged to the previous mount, aborted during identity revalidation.
  const [memory, setMemory] = useState<LibraryMemory>(() => ({ ...saved,
    removals: saved.removals.map(entry => entry.checking ? { ...entry, checking: false } : entry),
  }));
  const { userId, tenantId, removals, accepted } = memory;
  const [filters, setFilters] = useState(initial);
  const [search, setSearch] = useState("");
  const [label, setLabel] = useState<CourseSummary>();
  const [selected, setSelected] = useState<string>();
  const [confirm, setConfirm] = useState<Selection>();
  const [notice, setNotice] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const active = useRef(new Map<string, AbortController>());
  const client = useQueryClient();
  const scopeKey = ["personal", userId, tenantId];
  const list = useQuery({ ...readOptions, queryKey: [...scopeKey, "list", filters], queryFn: ({ signal }) => api.list(filters, signal) });
  const data = list.data;
  const refresh = useCallback(() => {
    const lists = { queryKey: ["personal", userId, tenantId, "list"] };
    void client.cancelQueries(lists);
    void client.invalidateQueries(lists);
  }, [client, userId, tenantId]);
  const missing = useCallback(() => {
    setSelected(undefined); setConfirm(undefined); setNotice("Tệp không còn khả dụng. Hãy kiểm tra lại danh sách.");
    setMemory(current => current.accepted?.id === selected ? { ...current, accepted: undefined } : current);
    requestAnimationFrame(() => heading.current?.focus()); refresh();
  }, [refresh, selected]);

  useLayoutEffect(() => {
    heading.current?.focus({ preventScroll: true });
    const requests = active.current;
    return () => { requests.forEach(request => request.abort()); requests.clear(); };
  }, []);
  useLayoutEffect(() => { remember(memory); }, [memory, remember]);
  useEffect(() => {
    if (data && data.page > Math.max(1, data.totalPages)) {
      setFilters(current => ({ ...current, page: Math.max(1, data.totalPages) }));
    }
  }, [data]);

  function record(entry: Removal) {
    setMemory(current => ({ ...current,
      accepted: current.accepted?.id === entry.id ? undefined : current.accepted,
      removals: [entry, ...current.removals.filter(item => item.id !== entry.id)],
    }));
  }
  async function removeOrCheck(file: Selection, write: boolean) {
    const { id, fileName } = file;
    if (active.current.has(id)) return;
    const controller = new AbortController(), signal = controller.signal;
    active.current.set(id, controller);
    const prior = removals.find(item => item.id === id)?.result;
    record({ id, fileName, checking: true, result: prior });
    try {
      let result;
      if (write) {
        try {
          result = await session.withCsrf(userId, csrf => api.remove(id, csrf, signal));
        } catch (error) {
          if (signal.aborted || (error instanceof ApiError && error.status && error.status >= 400 && error.status < 500 && error.status !== 404)) throw error;
          // A dropped or undecodable write can already have revoked reads. Never replay DELETE automatically.
          result = await api.deletion(id, signal);
        }
      } else result = await api.deletion(id, signal);
      if (!signal.aborted) record({ id, fileName, result });
    } catch (error) {
      if (!signal.aborted) record({ id, fileName, result: prior, error });
    } finally {
      active.current.delete(id);
      if (!signal.aborted && (write || !prior)) refresh();
    }
  }
  function uploaded(doc: PersonalDocument) {
    setMemory(current => ({ ...current, draft: {}, accepted: { id: doc.id, fileName: doc.fileName } }));
    setNotice(""); refresh();
  }
  const focusUpload = () => {
    const target = document.getElementById("personal-file") ?? document.querySelector<HTMLElement>(".personal-chosen");
    target?.closest("form")?.scrollIntoView({ block: "start", behavior: "smooth" });
    target?.focus({ preventScroll: true });
  };
  const [params, setParams] = useSearchParams();
  useEffect(() => {
    if (params.get(UPLOAD_PARAM) === null) return;
    focusUpload();
    setParams(current => { const next = new URLSearchParams(current); next.delete(UPLOAD_PARAM); return next; }, { replace: true });
  }, [params, setParams]);
  const labelCourses = useLabelCourses(memory);
  const labelNames = new Map((labelCourses.data?.courses ?? []).map(course => [course.id, `${course.code} · ${course.name}`]));
  const update = (value: Partial<Filters>) => setFilters(current => ({ ...current, ...value, page: 1 }));
  const filtered = !!(filters.q || filters.status || filters.courseId);
  const items = data?.items.filter(doc => !removals.some(item => item.id === doc.id && (item.result || item.checking || list.isFetching)));
  return <div className="page-stack personal-library">
    <DocumentsHeader active="mine" tenantId={tenant.id} canUploadCourse={tenant.role !== "student"} headingRef={heading}
      onUploadHere={focusUpload}
      actions={<Button icon="refresh" aria-label="Làm mới danh sách" disabled={list.isFetching || list.isError} onClick={refresh}>Làm mới</Button>} />
    <UploadForm api={api} memory={memory} onAccepted={uploaded} onDenied={onDenied} update={draft => setMemory(current => ({ ...current, draft }))} />
    {accepted && <div className="personal-notice"><p role="status">{"Đã lưu bản gốc · " + accepted.fileName}</p>
      <Button onClick={() => setSelected(accepted.id)}>Mở tệp vừa tải</Button></div>}
    {notice && <p className="live-notice" role="alert">{notice}</p>}
    {removals.map(entry => <RemovalNotice key={entry.id} entry={entry} onConfirm={() => setConfirm(entry)} onCheck={() => removeOrCheck(entry, false)} />)}
    <section className="panel personal-list" aria-label="Danh sách tệp cá nhân">
      <div className="personal-actions personal-filters">
        <form role="search" className="live-search" autoComplete="off" onSubmit={event => { event.preventDefault(); update({ q: search.trim() }); }}>
          <SearchInput aria-label="Tìm theo tên tệp" placeholder="Tìm theo tên tệp…" maxLength={100} value={search} onChange={e => setSearch(e.target.value)} />
          <Button type="submit">Tìm</Button>
        </form>
        <SelectField aria-label="Lọc theo trạng thái" value={filters.status} onChange={e => update({ status: e.target.value as Filters["status"] })}>
          <option value="">Tất cả trạng thái</option>
          {Object.entries(statusLabels).map(([key, text]) => <option value={key} key={key}>{text}</option>)}
        </SelectField>
        <CourseLabel scope={memory} filter value={label} onChange={course => { setLabel(course); update({ courseId: course?.id }); }} />
        <Button variant="ghost" onClick={() => { setFilters(initial); setLabel(undefined); setSearch(""); }}>Đặt lại</Button>
      </div>
      {list.isError ? <ReadError error={list.error} onRetry={() => void list.refetch()} />
        : list.isPending ? <p className="live-loading" role="status">Đang tải danh sách tệp…</p> : data && <>
          {!items?.length ? <EmptyState title={filtered ? "Không tìm thấy tệp" : "Chưa có tệp cá nhân"}
            description={filtered ? "Hãy thử từ khóa khác hoặc đặt lại bộ lọc." : "Chọn một tệp PDF hoặc DOCX ở trên để lưu vào thư viện."} /> :
            <ul className="personal-rows">{items.map(doc => <li key={doc.id}>
              <span className="personal-icon"><Icon name="file" size={22} /></span>
              <div><strong>{doc.fileName}</strong>
                <small>{doc.format} · {formatBytes(doc.byteSize)} · {formatInstant(doc.uploadedAt ?? doc.createdAt)}
                  {doc.courseId && " · Nhãn: " + (labelNames.get(doc.courseId) ?? (doc.courseId === label?.id ? label.name : "môn học không còn trong danh sách"))}</small>
              </div>
              <span className={"status-badge status-" + doc.uiStatus}><span className="status-dot" />{stateLabel(doc)}</span>
              <div className="personal-actions">
                <Button icon="eye" aria-label={"Xem " + doc.fileName} onClick={() => { setNotice(""); setSelected(doc.id); }}>Xem</Button>
                <Button icon="trash" variant="danger" aria-label={"Xóa " + doc.fileName} onClick={() => setConfirm(doc)}>Xóa</Button>
              </div>
            </li>)}</ul>}
          <div className="pagination"><span>{data.total} tệp · Trang {data.page} / {Math.max(1, data.totalPages)}</span>
            <div className="pagination-controls">
              <Button aria-label="Trang trước" disabled={filters.page === 1} onClick={() => setFilters({ ...filters, page: filters.page - 1 })}>Trước</Button>
              <Button aria-label="Trang sau" disabled={filters.page >= Math.min(10000, data.totalPages)} onClick={() => setFilters({ ...filters, page: filters.page + 1 })}>Sau</Button>
            </div>
          </div>
        </>}
    </section>
    {selected && <PersonalDetails key={selected} api={api} scopeKey={scopeKey} documentId={selected} onClose={() => setSelected(undefined)}
      onMissing={missing} onRemove={setConfirm} refreshList={refresh} />}
    {confirm && <Modal open title="Xóa tệp cá nhân?" onClose={() => setConfirm(undefined)}>
      <p>Bạn sẽ xóa <strong>{confirm.fileName}</strong> khỏi thư viện cá nhân tại <strong>{tenant.name}</strong>. Bạn không thể khôi phục tệp trong thư viện.</p>
      <div className="modal-footer"><Button onClick={event => {
        event.currentTarget.closest("dialog")?.close();
        setConfirm(undefined);
      }}>Hủy</Button>
        <Button variant="danger" onClick={() => {
          setConfirm(undefined); setSelected(undefined); setNotice("");
          void removeOrCheck(confirm, true);
          requestAnimationFrame(() => heading.current?.focus());
        }}>Xác nhận xóa</Button></div>
    </Modal>}
  </div>;
}
