import { useEffect, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button, LoadingSkeleton } from "../../../shared/ui/Primitives";
import { ReadError } from "../../workspace/components/ReadError";
import { readOptions } from "../../workspace/model/readQueries";
import { managementApi as defaultApi, type ManagementApi, type TenantProfile } from "../api/managementApi";
import { Feedback, type TenantProps } from "../components/common";
import { clearDrafts, useDraft } from "../model/drafts";
import { manageKey, useAction } from "../model/useAction";
import "../management.css";

export default function OrganizationPage({ userId, tenant, api = defaultApi }: TenantProps & { api?: ManagementApi }) {
  const profile = useQuery({ ...readOptions, queryKey: manageKey(userId, tenant.id, "profile"), queryFn: ({ signal }) => api.profile(tenant.id, signal) });
  const owner = tenant.role === "tenant_owner";
  return <div className="page-stack manage-page">
    <header className="manage-header"><div><h1 tabIndex={-1}>Tổ chức</h1><p className="page-description">Thông tin của {tenant.name}.</p></div></header>
    {!owner ? <p className="muted-copy">Chỉ chủ sở hữu tổ chức sửa được thông tin này.</p>
      : profile.isError ? <ReadError error={profile.error} onRetry={() => void profile.refetch()} />
      : !profile.data ? <LoadingSkeleton label="Đang tải thông tin tổ chức…" lines={3} />
      : <>
        <SettingsForm userId={userId} tenantId={tenant.id} profile={profile.data} api={api} />
        {profile.data.plan && <section className="panel manage-panel" aria-label="Gói và hạn mức">
          <h2 className="manage-subtitle">Gói và hạn mức</h2>
          <dl className="manage-facts">
            <div><dt>Gói</dt><dd>{profile.data.plan}</dd></div>
            {profile.data.maxUsers !== undefined && <div><dt>Thành viên tối đa</dt><dd>{profile.data.maxUsers}</dd></div>}
            {profile.data.maxCourses !== undefined && <div><dt>Môn học tối đa</dt><dd>{profile.data.maxCourses}</dd></div>}
            {profile.data.maxStorageMB !== undefined && <div><dt>Dung lượng tối đa</dt><dd>{profile.data.maxStorageMB} MB</dd></div>}
          </dl>
        </section>}
      </>}
  </div>;
}

type Fields = Pick<TenantProfile, "name" | "domain" | "description">;

function SettingsForm({ userId, tenantId, profile, api }: { userId: string; tenantId: string; profile: TenantProfile; api: ManagementApi }) {
  const action = useAction(userId);
  const draftKey = `${userId}:${tenantId}:settings`;
  // Only an edit is stored: without one the fields follow the saved organisation.
  const [edited, setEdited] = useDraft<Fields | null>(draftKey, null);
  const value: Fields = edited ?? { name: profile.name, domain: profile.domain, description: profile.description };
  const saved = edited !== null && edited.name === profile.name && edited.domain === profile.domain && edited.description === profile.description;
  useEffect(() => { if (saved) clearDrafts(draftKey); }, [saved, draftKey]);
  const change = (patch: Partial<Fields>) => setEdited({ ...value, ...patch });
  const save = (event: FormEvent) => {
    event.preventDefault();
    const next = { name: value.name.trim(), domain: value.domain.trim(), description: value.description.trim() };
    if (!next.name) return;
    setEdited(next);
    // Send only what changed; an empty domain or description clears it.
    const patch = Object.fromEntries(Object.entries(next).filter(([key, text]) => text !== profile[key as keyof Fields]));
    if (Object.keys(patch).length === 0) return;
    void action.run(csrf => api.updateSettings(tenantId, patch, csrf), "Đã lưu thông tin tổ chức.");
  };
  return <section className="panel manage-panel">
    <form className="manage-form" aria-label="Thông tin tổ chức" onSubmit={save}>
      <label htmlFor="org-name">Tên tổ chức</label>
      <input id="org-name" className="manage-input" maxLength={150} required value={value.name} onChange={e => change({ name: e.target.value })} />
      <label htmlFor="org-domain">Tên miền <span>(không bắt buộc)</span></label>
      <input id="org-domain" className="manage-input" maxLength={253} value={value.domain} onChange={e => change({ domain: e.target.value })} />
      <label htmlFor="org-description">Mô tả <span>(không bắt buộc)</span></label>
      <textarea id="org-description" className="manage-input" rows={3} maxLength={2000} value={value.description} onChange={e => change({ description: e.target.value })} />
      <Feedback error={action.error} notice={action.notice} />
      <div className="manage-actions"><Button type="submit" variant="primary" disabled={action.busy || !value.name.trim()}>Lưu thay đổi</Button></div>
    </form>
  </section>;
}
