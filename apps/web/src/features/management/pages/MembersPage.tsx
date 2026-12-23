import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button, EmptyState, LoadingSkeleton, Modal, Pagination, SelectField } from "../../../shared/ui/Primitives";
import { ReadError } from "../../workspace/components/ReadError";
import { formatInstant, readOptions } from "../../workspace/model/readQueries";
import { managementApi as defaultApi, type ManagementApi, type Member, type TenantRole } from "../api/managementApi";
import { ConfirmDialog, CopyId, Feedback, type TenantProps } from "../components/common";
import { activeMembers, INVITATION_STATUS_LABELS, invitableRoles, manageableRoles, MEMBER_STATUS_LABELS, personNames, ROLE_LABELS } from "../model/labels";
import { clearDrafts, useDraft } from "../model/drafts";
import { manageKey, useAction } from "../model/useAction";
import "../management.css";

const PAGE_SIZE = 20;

export default function MembersPage({ userId, userName, tenant, api = defaultApi }: TenantProps & { api?: ManagementApi }) {
  const [view, setView] = useState<"members" | "invitations">("members");
  const [roleFilter, setRoleFilter] = useState<TenantRole | "">("");
  const [page, setPage] = useState(1);
  const draftKey = `${userId}:${tenant.id}:person`;
  const [dialog, setDialog] = useDraft<"invite" | "add" | null>(`${draftKey}:dialog`, null);
  const [revoking, setRevoking] = useState<Member | null>(null);
  const [changing, setChanging] = useState<{ member: Member; role: TenantRole } | null>(null);
  const action = useAction(userId);
  const members = useQuery({ ...readOptions, queryKey: manageKey(userId, tenant.id, "members"),
    queryFn: ({ signal }) => api.allMembers(tenant.id, signal) });
  const invitations = useQuery({ ...readOptions, queryKey: manageKey(userId, tenant.id, "invitations"),
    queryFn: ({ signal }) => api.allInvitations(tenant.id, signal) });
  const name = personNames(members.data ?? [], invitations.data ?? [], { id: userId, name: userName });
  // Filtered and paged here: the server's list also counts revoked memberships.
  const matching = activeMembers(members.data ?? []).filter(m => !roleFilter || m.role === roleFilter);
  const current = Math.min(page, Math.max(1, Math.ceil(matching.length / PAGE_SIZE)));
  const shown = matching.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const closeDialog = () => { setDialog(null); clearDrafts(draftKey); };
  // Names are chosen by their owners and can repeat; confirmations add the email.
  const who = (id: string) => name.email(id) ? `${name(id)} (${name.email(id)})` : name(id);
  const manageable = manageableRoles(tenant.role);
  const open = (next: "invite" | "add") => { action.clear(); clearDrafts(draftKey); setDialog(next); };

  return <div className="page-stack manage-page">
    <header className="manage-header">
      <div><h1 tabIndex={-1}>Thành viên</h1><p className="page-description">Người thuộc {tenant.name} và vai trò của họ.</p></div>
      <div className="manage-header-actions">
        <Button variant="primary" icon="plus" onClick={() => open("invite")}>Mời qua email</Button>
        <Button onClick={() => open("add")}>Thêm bằng mã tài khoản</Button>
      </div>
    </header>
    <div className="manage-switch" role="group" aria-label="Chọn danh sách">
      <button type="button" aria-pressed={view === "members"} onClick={() => setView("members")}>Thành viên</button>
      <button type="button" aria-pressed={view === "invitations"} onClick={() => setView("invitations")}>Lời mời</button>
    </div>
    {!dialog && <Feedback error={action.error} notice={action.notice} />}

    {view === "members" ? <section className="panel manage-panel" aria-label="Danh sách thành viên">
      <div className="manage-toolbar">
        <SelectField aria-label="Lọc theo vai trò" value={roleFilter} onChange={e => { setRoleFilter(e.target.value as TenantRole | ""); setPage(1); }}>
          <option value="">Tất cả vai trò</option>
          {Object.entries(ROLE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </SelectField>
      </div>
      {members.isError ? <ReadError error={members.error} onRetry={() => void members.refetch()} />
        : members.isPending ? <LoadingSkeleton label="Đang tải thành viên…" lines={3} />
        : shown.length === 0 ? <EmptyState title="Không có thành viên" description="Không có ai khớp với vai trò đã chọn." />
        : <ul className="manage-rows">{shown.map(member => {
          const self = member.userId === userId;
          const editable = !self && manageable.includes(member.role);
          return <li key={member.id}>
            <div className="manage-person"><strong>{name(member.userId)}</strong>
              {name.email(member.userId) && <small>{name.email(member.userId)}</small>}
              <small>{MEMBER_STATUS_LABELS[member.status] ?? member.status} <CopyId value={member.userId} /></small></div>
            {editable ? <SelectField aria-label={`Vai trò của ${name(member.userId)}`} value={member.role} disabled={action.busy}
              onChange={e => { action.clear(); setChanging({ member, role: e.target.value as TenantRole }); }}>
              {manageable.map(r => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
            </SelectField> : <span className="manage-tag">{ROLE_LABELS[member.role]}</span>}
            {editable ? <Button variant="danger" aria-label={`Thu hồi ${name(member.userId)}`} disabled={action.busy} onClick={() => setRevoking(member)}>Thu hồi</Button> : <span />}
          </li>;
        })}</ul>}
      {matching.length > PAGE_SIZE && <Pagination page={current} pageSize={PAGE_SIZE} total={matching.length} onPageChange={setPage} />}
    </section> : <section className="panel manage-panel" aria-label="Danh sách lời mời">
      {invitations.isError ? <ReadError error={invitations.error} onRetry={() => void invitations.refetch()} />
        : invitations.isPending ? <LoadingSkeleton label="Đang tải lời mời…" lines={3} />
        : invitations.data.length === 0 ? <EmptyState title="Chưa có lời mời" description="Bấm “Mời qua email” để thêm người vào tổ chức." />
        : <ul className="manage-rows">{invitations.data.map(item => <li key={item.id}>
          <div className="manage-person"><strong>{item.email}</strong>
            <small>{ROLE_LABELS[item.role]} · hết hạn {formatInstant(item.expiresAt)}</small></div>
          <span className="manage-tag">{INVITATION_STATUS_LABELS[item.status] ?? item.status}</span>
          <div className="manage-actions">
            {(item.status === "pending" || item.status === "expired") && manageable.includes(item.role) &&
              <Button aria-label={`Gửi lại cho ${item.email}`} disabled={action.busy} onClick={() => void action.run(csrf => api.resendInvitation(tenant.id, item.id, csrf), "Đã gửi lại lời mời.")}>Gửi lại</Button>}
            {item.status === "pending" && manageable.includes(item.role) &&
              <Button variant="danger" aria-label={`Hủy lời mời ${item.email}`} disabled={action.busy} onClick={() => void action.run(csrf => api.revokeInvitation(tenant.id, item.id, csrf), "Đã hủy lời mời.")}>Hủy</Button>}
          </div>
        </li>)}</ul>}
    </section>}

    <Modal open={dialog === "invite"} title="Mời qua email" onClose={closeDialog}>
      {dialog === "invite" && <PersonForm draftKey={`${draftKey}:email`} kind="email" roles={invitableRoles(tenant.role)} busy={action.busy} error={action.error}
        hint="Người được mời đăng nhập bằng đúng email này rồi mở link trong thư. Người chưa có tài khoản hiện chưa đặt được mật khẩu, nên hãy bảo họ đăng ký trước."
        submit="Gửi lời mời" onSubmit={async (email, role) => { if (await action.run(csrf => api.invite(tenant.id, email, role, csrf), "Đã gửi lời mời.")) { closeDialog(); setView("invitations"); } }} />}
    </Modal>
    <Modal open={dialog === "add"} title="Thêm bằng mã tài khoản" onClose={closeDialog}>
      {dialog === "add" && <PersonForm draftKey={`${draftKey}:id`} kind="id" roles={manageable} busy={action.busy} error={action.error}
        hint="Người cần thêm mở trang Tài khoản, bấm “Chép mã tài khoản” rồi gửi mã cho bạn."
        submit="Thêm thành viên" onSubmit={async (accountId, role) => { if (await action.run(csrf => api.addMember(tenant.id, accountId, role, csrf), "Đã thêm thành viên.")) closeDialog(); }} />}
    </Modal>
    <ConfirmDialog open={Boolean(changing)} title="Đổi vai trò" confirmLabel="Đổi vai trò" busy={action.busy}
      message={changing ? `Đổi ${who(changing.member.userId)} thành ${ROLE_LABELS[changing.role]}? Mọi phân công giảng dạy và ghi danh môn học của người này sẽ bị xóa, đổi lại vai trò cũ cũng không khôi phục.` : ""}
      onClose={() => setChanging(null)}
      onConfirm={() => { const target = changing!; void action.run(csrf => api.changeRole(tenant.id, target.member.id, target.role, csrf), "Đã đổi vai trò.").then(() => setChanging(null)); }} />
    <ConfirmDialog open={Boolean(revoking)} title="Thu hồi thành viên" confirmLabel="Thu hồi" busy={action.busy}
      message={revoking ? `${who(revoking.userId)} sẽ mất quyền truy cập tổ chức này, gồm cả tài liệu và hỏi đáp của các môn.` : ""}
      onClose={() => setRevoking(null)}
      onConfirm={() => { const target = revoking!; void action.run(csrf => api.revokeMember(tenant.id, target.id, csrf), "Đã thu hồi.").then(() => setRevoking(null)); }} />
  </div>;
}

function PersonForm({ draftKey, kind, roles, hint, submit, busy, error, onSubmit }: {
  draftKey: string; kind: "email" | "id"; roles: TenantRole[]; hint: string; submit: string; busy: boolean; error: string;
  onSubmit: (value: string, role: TenantRole) => void;
}) {
  const [value, setValue] = useDraft(`${draftKey}:value`, "");
  const [role, setRole] = useDraft<TenantRole>(`${draftKey}:role`, roles.includes("student") ? "student" : roles[0]);
  const [invalidValue, setInvalidValue] = useState("");
  const send = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = value.trim();
    const ok = kind === "email" ? /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed) : /^[a-f0-9]{24}$/.test(trimmed);
    if (!ok) { setInvalidValue(kind === "email" ? "Email chưa đúng định dạng." : "Mã tài khoản gồm 24 ký tự 0-9, a-f."); return; }
    setInvalidValue("");
    onSubmit(trimmed, role);
  };
  return <form className="manage-form" onSubmit={send} noValidate>
    <label htmlFor="person-value">{kind === "email" ? "Email" : "Mã tài khoản"}</label>
    <input id="person-value" className="manage-input" type={kind === "email" ? "email" : "text"} autoComplete="off" value={value}
      aria-invalid={Boolean(invalidValue)} aria-describedby="person-hint" onChange={e => setValue(e.target.value)} />
    <label htmlFor="person-role">Vai trò</label>
    <SelectField id="person-role" value={role} onChange={e => setRole(e.target.value as TenantRole)}>
      {roles.map(r => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
    </SelectField>
    <p id="person-hint" className="muted-copy">{hint}</p>
    {(invalidValue || error) && <p role="alert" className="live-notice manage-error">{invalidValue || error}</p>}
    <div className="manage-actions"><Button type="submit" variant="primary" disabled={busy}>{submit}</Button></div>
  </form>;
}
