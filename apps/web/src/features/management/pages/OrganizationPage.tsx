import { useEffect, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "../../../shared/ui/Primitives";
import { useAuthSession } from "../../auth/model/AuthSessionProvider";
import { managementApi as defaultApi, type ManagementApi } from "../api/managementApi";
import { Feedback, type TenantProps } from "../components/common";
import { clearDrafts, useDraft } from "../model/drafts";
import { useAction } from "../model/useAction";
import "../management.css";

export default function OrganizationPage({ userId, tenant, api = defaultApi }: TenantProps & { api?: ManagementApi }) {
  const { state } = useAuthSession();
  const action = useAction(userId);
  const draftKey = `${userId}:${tenant.id}:settings`;
  // Only an edit is stored: without one the field follows the organisation's current name.
  const [edited, setName] = useDraft<string | null>(`${draftKey}:name`, null);
  const name = edited ?? tenant.name;
  // The edit is dropped once the reloaded organisation carries it, so no old name can flash back.
  useEffect(() => { if (edited !== null && edited === tenant.name) clearDrafts(`${draftKey}:name`); }, [edited, tenant.name, draftKey]);
  const [description, setDescription] = useDraft(`${draftKey}:description`, "");
  const owner = tenant.role === "tenant_owner";
  const save = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return;
    // Keep exactly what is sent, so the edit matches the reloaded name and is dropped.
    setName(name.trim());
    // An empty description is left out so it does not erase the stored one.
    void action.run(csrf => api.updateSettings(tenant.id, { name: name.trim(), ...(description.trim() ? { description: description.trim() } : {}) }, csrf), "Đã lưu thông tin tổ chức.")
      .then(ok => { if (ok) clearDrafts(`${draftKey}:description`); });
  };
  return <div className="page-stack manage-page">
    <header className="manage-header"><div><h1 tabIndex={-1}>Tổ chức</h1><p className="page-description">Thông tin của {tenant.name}.</p></div></header>
    {owner ? <section className="panel manage-panel">
      <form className="manage-form" aria-label="Thông tin tổ chức" onSubmit={save}>
        <label htmlFor="org-name">Tên tổ chức</label>
        <input id="org-name" className="manage-input" maxLength={150} required value={name} onChange={e => setName(e.target.value)} />
        <label htmlFor="org-description">Mô tả mới <span>(để trống nếu không đổi)</span></label>
        <textarea id="org-description" className="manage-input" rows={3} maxLength={2000} value={description} onChange={e => setDescription(e.target.value)} />
        <Feedback error={action.error} notice={action.notice} />
        <div className="manage-actions"><Button type="submit" variant="primary" disabled={action.busy || !name.trim()}>Lưu thay đổi</Button></div>
      </form>
    </section> : <p className="muted-copy">Chỉ chủ sở hữu tổ chức sửa được thông tin này.</p>}
    {state.account?.platformRole === "platform_admin" && <CreateTenant userId={userId} api={api} />}
  </div>;
}

/** Platform administrators only; the server checks the role again. */
export function CreateTenant({ userId, api = defaultApi }: { userId: string; api?: ManagementApi }) {
  const client = useQueryClient();
  const draftKey = `${userId}:new-organisation`;
  const [name, setName] = useDraft(`${draftKey}:name`, "");
  const [code, setCode] = useDraft(`${draftKey}:code`, "");
  const action = useAction(userId);
  const create = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return;
    const ok = await action.run(csrf => api.createTenant({ name: name.trim(), ...(code.trim() ? { code: code.trim() } : {}) }, csrf), `Đã tạo tổ chức ${name.trim()}. Tổ chức mới có trong danh sách tổ chức của không gian làm việc.`);
    if (!ok) return;
    clearDrafts(draftKey);
    // The workspace and the account page each cache their own organisation list.
    for (const scope of ["workspace", "account"]) void client.invalidateQueries({ queryKey: [scope, userId, "tenants"] });
  };
  return <section className="panel manage-panel">
    <form className="manage-form" aria-label="Tạo tổ chức mới" onSubmit={event => void create(event)}>
      <h2>Tạo tổ chức mới</h2>
      <p className="muted-copy">Dành cho quản trị nền tảng. Bạn sẽ là chủ sở hữu tổ chức mới.</p>
      <label htmlFor="new-org-name">Tên tổ chức</label>
      <input id="new-org-name" className="manage-input" maxLength={150} required value={name} onChange={e => setName(e.target.value)} />
      <label htmlFor="new-org-code">Mã <span>(không bắt buộc; chữ thường, số, gạch nối)</span></label>
      <input id="new-org-code" className="manage-input" maxLength={40} pattern="[a-z0-9]+(-[a-z0-9]+)*" value={code} onChange={e => setCode(e.target.value.toLowerCase())} />
      <Feedback error={action.error} notice={action.notice} />
      <div className="manage-actions"><Button type="submit" variant="primary" disabled={action.busy || !name.trim()}>Tạo tổ chức</Button></div>
    </form>
  </section>;
}
