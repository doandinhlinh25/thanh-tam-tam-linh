import { useEffect, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button, EmptyState, LoadingSkeleton, Modal, Pagination, SearchInput, SelectField } from "../../../shared/ui/Primitives";
import { ReadError } from "../../workspace/components/ReadError";
import { readOptions } from "../../workspace/model/readQueries";
import { managementApi as defaultApi, type ManagementApi, type PlatformTenant, type TenantStatus } from "../api/managementApi";
import { ConfirmDialog, Feedback } from "../components/common";
import { clearDrafts, useDraft } from "../model/drafts";
import { ROLE_LABELS, TENANT_STATUS_LABELS } from "../model/labels";
import { manageKey, useAction } from "../model/useAction";
import "../management.css";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** The password reset page is not published through the gateway yet, so say what the invitee needs. */
const OWNER_HINT = "Nên dùng email đã có tài khoản: người chưa có tài khoản hiện chưa đặt được mật khẩu.";

/** Platform administrators only; every call is checked again by the server. */
export default function PlatformPage({ userId, api = defaultApi }: { userId: string; api?: ManagementApi }) {
  const [draft, setDraft] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<TenantStatus | "">("");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useDraft<PlatformTenant | null>(`${userId}:platform:opened`, null);
  const [creating, setCreating] = useDraft(`${userId}:platform:create:open`, false);
  const [removed, setRemoved] = useState("");
  const action = useAction(userId);
  const tenants = useQuery({ ...readOptions, queryKey: manageKey(userId, "platform", "tenants", search, status, page),
    queryFn: ({ signal }) => api.platformTenants({ search, status, page }, signal) });
  const lastPage = tenants.data ? Math.max(1, tenants.data.totalPages) : undefined;
  useEffect(() => { if (lastPage && page > lastPage) setPage(lastPage); }, [page, lastPage]);
  const closeCreate = () => { setCreating(false); clearDrafts(`${userId}:platform:create:`); };

  return <div className="page-stack manage-page">
    <header className="manage-header">
      <div><h1 tabIndex={-1}>Quản trị nền tảng</h1><p className="page-description">Mọi tổ chức trên hệ thống: tạo mới, trạng thái và chủ sở hữu.</p></div>
      <div className="manage-header-actions"><Button variant="primary" icon="plus" onClick={() => { action.clear(); setRemoved(""); clearDrafts(`${userId}:platform:create:`); setCreating(true); }}>Tạo tổ chức</Button></div>
    </header>
    {!creating && <Feedback error={action.error} notice={removed || action.notice} />}
    <form className="manage-toolbar" role="search" onSubmit={(event: FormEvent) => { event.preventDefault(); setSearch(draft.trim()); setPage(1); }}>
      <SearchInput aria-label="Tìm tổ chức" placeholder="Tìm theo tên hoặc mã…" maxLength={100} value={draft} onChange={e => setDraft(e.target.value)} />
      <Button type="submit">Tìm</Button>
      <SelectField aria-label="Lọc theo trạng thái" value={status} onChange={e => { setStatus(e.target.value as TenantStatus | ""); setPage(1); }}>
        <option value="">Tất cả trạng thái</option>
        {Object.entries(TENANT_STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </SelectField>
    </form>
    <section className="manage-cards" aria-label="Danh sách tổ chức">
      {tenants.isError ? <ReadError error={tenants.error} onRetry={() => void tenants.refetch()} />
        : tenants.isPending ? <LoadingSkeleton label="Đang tải tổ chức…" lines={3} />
        : tenants.data.items.length === 0 ? <EmptyState title="Không có tổ chức" description="Không có tổ chức nào khớp bộ lọc." />
        : tenants.data.items.map(tenant => <article key={tenant.id} className="panel manage-card">
          <div><strong>{tenant.code}</strong><span className={`manage-tag is-${tenant.status}`}>{TENANT_STATUS_LABELS[tenant.status]}</span></div>
          <h2>{tenant.name}</h2>
          <p>Gói {tenant.plan || "—"}</p>
          <Button aria-label={`Quản lý ${tenant.name}`} onClick={() => { action.clear(); setRemoved(""); setSelected(tenant); }}>Quản lý</Button>
        </article>)}
    </section>
    {tenants.data && tenants.data.totalPages > 1 && <Pagination page={page} pageSize={10} total={tenants.data.total} onPageChange={setPage} />}
    <Modal open={creating} title="Tạo tổ chức" onClose={closeCreate}>
      {creating && <CreateTenantForm userId={userId} busy={action.busy} error={action.error} onSubmit={async input => {
        const done = input.ownerEmail ? `Đã tạo ${input.name} và gửi lời mời chủ sở hữu tới ${input.ownerEmail}.` : `Đã tạo ${input.name}. Bạn là chủ sở hữu.`;
        if (await action.run(csrf => api.createTenant(input, csrf), done)) closeCreate();
      }} />}
    </Modal>
    <Modal open={Boolean(selected)} title={selected?.name ?? "Tổ chức"} size="large" onClose={() => setSelected(null)}>
      {selected && <TenantPanel key={selected.id} userId={userId} api={api}
        tenant={tenants.data?.items.find(item => item.id === selected.id) ?? selected}
        onStatus={next => setSelected(open => open?.id === selected.id ? { ...open, status: next } : open)}
        onDeleted={name => { setSelected(open => open?.id === selected.id ? null : open); setRemoved(`Đã xóa tổ chức ${name}.`); }} />}
    </Modal>
  </div>;
}

function CreateTenantForm({ userId, busy, error, onSubmit }: {
  userId: string; busy: boolean; error: string; onSubmit: (input: { name: string; code?: string; ownerEmail?: string }) => void;
}) {
  const [input, setInput] = useDraft(`${userId}:platform:create:input`, { name: "", code: "", ownerEmail: "" });
  const [problem, setProblem] = useState("");
  const send = (event: FormEvent) => {
    event.preventDefault();
    const name = input.name.trim(), code = input.code.trim(), ownerEmail = input.ownerEmail.trim().toLowerCase();
    if (!name) return setProblem("Hãy nhập tên tổ chức.");
    if (code && !(code.length >= 2 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(code))) return setProblem("Mã gồm ít nhất 2 ký tự: chữ thường không dấu, số và gạch nối.");
    if (ownerEmail && !EMAIL.test(ownerEmail)) return setProblem("Email chủ sở hữu chưa đúng định dạng.");
    setProblem("");
    onSubmit({ name, ...(code ? { code } : {}), ...(ownerEmail ? { ownerEmail } : {}) });
  };
  return <form className="manage-form" aria-label="Tạo tổ chức mới" onSubmit={send} noValidate>
    <label htmlFor="new-org-name">Tên tổ chức</label>
    <input id="new-org-name" className="manage-input" maxLength={150} value={input.name} onChange={e => setInput({ ...input, name: e.target.value })} />
    <label htmlFor="new-org-code">Mã <span>(không bắt buộc)</span></label>
    <input id="new-org-code" className="manage-input" maxLength={40} value={input.code} onChange={e => setInput({ ...input, code: e.target.value.toLowerCase() })} />
    <label htmlFor="new-org-owner">Email chủ sở hữu <span>(để trống nếu là bạn)</span></label>
    <input id="new-org-owner" className="manage-input" type="email" autoComplete="off" maxLength={254} value={input.ownerEmail} aria-describedby="new-org-owner-hint" onChange={e => setInput({ ...input, ownerEmail: e.target.value })} />
    <p id="new-org-owner-hint" className="muted-copy">{OWNER_HINT}</p>
    {(problem || error) && <p role="alert" className="live-notice manage-error">{problem || error}</p>}
    {error && input.ownerEmail && <p className="muted-copy">Gửi thư có thể chậm: hãy tìm tổ chức trong danh sách trước khi tạo lại.</p>}
    <div className="manage-actions"><Button type="submit" variant="primary" disabled={busy}>Tạo tổ chức</Button></div>
  </form>;
}

function TenantPanel({ userId, tenant, api, onStatus, onDeleted }: {
  userId: string; tenant: PlatformTenant; api: ManagementApi; onStatus: (status: TenantStatus) => void; onDeleted: (name: string) => void;
}) {
  const action = useAction(userId);
  const stats = useQuery({ ...readOptions, queryKey: manageKey(userId, "platform", "stats", tenant.id), queryFn: ({ signal }) => api.tenantStats(tenant.id, signal) });
  // Only the administrator's pick is kept; without one the box follows the organisation.
  const [picked, setStatus] = useState<TenantStatus | null>(null);
  const status = picked ?? tenant.status;
  const [email, setEmail] = useState("");
  const [typed, setTyped] = useState("");
  const [confirm, setConfirm] = useState<"status" | "delete" | null>(null);
  const hasOwner = (stats.data?.byRole.tenant_owner ?? 0) > 0;

  return <div className="manage-course">
    <Feedback error={action.error} notice={action.notice} />
    {stats.isError ? <ReadError error={stats.error} onRetry={() => void stats.refetch()} />
      : !stats.data ? <LoadingSkeleton label="Đang tải số liệu…" lines={2} />
      : <dl className="manage-facts">
        <div><dt>Thành viên</dt><dd>{stats.data.members}{stats.data.memberQuotaLeft !== undefined && <small> còn {stats.data.memberQuotaLeft}</small>}</dd></div>
        {Object.entries(ROLE_LABELS).map(([role, label]) => <div key={role}><dt>{label}</dt><dd>{stats.data.byRole[role] ?? 0}</dd></div>)}
        <div><dt>Môn học</dt><dd>{stats.data.courses}{stats.data.courseQuotaLeft !== undefined && <small> còn {stats.data.courseQuotaLeft}</small>}</dd></div>
        <div><dt>Lượt ghi danh</dt><dd>{stats.data.enrollments}</dd></div>
      </dl>}

    {stats.data && !hasOwner && <section aria-label="Chủ sở hữu">
      <h3>Chưa có chủ sở hữu</h3>
      {tenant.status !== "active" ? <p className="muted-copy">Mở hoạt động tổ chức rồi mới gửi được lời mời.</p> : <>
        <p className="muted-copy">Gửi lại lời mời sẽ hủy lời mời chủ sở hữu trước đó. {OWNER_HINT}</p>
        <form className="manage-add" onSubmit={event => { event.preventDefault(); if (EMAIL.test(email.trim()))
          void action.run(csrf => api.inviteOwner(tenant.id, email, csrf), `Đã gửi lời mời chủ sở hữu tới ${email.trim().toLowerCase()}.`).then(ok => { if (ok) setEmail(""); }); }}>
          <input className="manage-input" type="email" aria-label="Email chủ sở hữu" placeholder="Email chủ sở hữu" value={email} onChange={e => setEmail(e.target.value)} />
          <Button type="submit" disabled={action.busy || !EMAIL.test(email.trim())}>Gửi lời mời</Button>
        </form>
      </>}
    </section>}

    <section aria-label="Trạng thái">
      <h3>Trạng thái</h3>
      <div className="manage-add">
        <SelectField aria-label="Trạng thái tổ chức" value={status} onChange={e => setStatus(e.target.value as TenantStatus)}>
          {Object.entries(TENANT_STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </SelectField>
        <Button disabled={action.busy || status === tenant.status} onClick={() => setConfirm("status")}>Đổi trạng thái</Button>
      </div>
    </section>

    <section aria-label="Xóa tổ chức">
      <h3>Xóa tổ chức</h3>
      <p className="muted-copy">Gõ mã <strong>{tenant.code}</strong> để bật nút xóa.</p>
      <div className="manage-add">
        <input className="manage-input" aria-label="Mã tổ chức cần xóa" autoComplete="off" value={typed} onChange={e => setTyped(e.target.value)} />
        <Button variant="danger" icon="trash" disabled={action.busy || typed.trim() !== tenant.code} onClick={() => setConfirm("delete")}>Xóa tổ chức</Button>
      </div>
    </section>

    <ConfirmDialog open={confirm === "status"} title="Đổi trạng thái" confirmLabel="Xác nhận" busy={action.busy}
      message={status === "active" ? `Mở lại ${tenant.name}: thành viên dùng được tổ chức như trước.` : `Chuyển ${tenant.name} sang “${TENANT_STATUS_LABELS[status]}”: thành viên sẽ không dùng được tổ chức cho tới khi mở lại.`}
      onClose={() => setConfirm(null)}
      onConfirm={() => void action.run(csrf => api.changeTenantStatus(tenant.id, status, csrf), "Đã đổi trạng thái.").then(ok => { setConfirm(null); if (ok) { onStatus(status); setStatus(null); } })} />
    <ConfirmDialog open={confirm === "delete"} title={`Xóa ${tenant.code}`} confirmLabel="Xác nhận xóa" busy={action.busy}
      message={`Xóa tổ chức “${tenant.name}”? Mọi tư cách thành viên và lời mời bị thu hồi; môn học và tài liệu không còn truy cập được. Không khôi phục được, và mã ${tenant.code} không dùng lại được.`}
      onClose={() => setConfirm(null)}
      onConfirm={() => void action.run(csrf => api.deleteTenant(tenant.id, csrf), "Đã xóa tổ chức.").then(ok => { setConfirm(null); if (ok) onDeleted(tenant.name); })} />
  </div>;
}
