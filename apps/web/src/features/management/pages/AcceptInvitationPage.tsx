import { useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "../../../shared/ui/Primitives";
import { routes } from "../../../app/routes";
import { useAuthSession } from "../../auth/model/AuthSessionProvider";
import { managementApi as defaultApi, type ManagementApi } from "../api/managementApi";
import { captureInvitationToken, clearInvitation } from "../model/invitationToken";
import { workspaceEnabled } from "../../workspace/config/workspaceConfig";
import { describeManagementError, ROLE_LABELS } from "../model/labels";
import { ApiError } from "../../../shared/api/apiError";
import "../management.css";

export default function AcceptInvitationPage({ api = defaultApi }: { api?: ManagementApi }) {
  const { state, session } = useAuthSession();
  const [token] = useState(() => captureInvitationToken(window.location, url => window.history.replaceState(window.history.state, "", url)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [accepted, setAccepted] = useState<{ tenantId?: string; role?: keyof typeof ROLE_LABELS }>();

  async function accept(userId: string) {
    setBusy(true); setError("");
    try {
      let result: typeof accepted;
      await session.withCsrf(userId, async csrf => { result = await api.acceptInvitation(token, csrf); });
      clearInvitation();
      setAccepted(result);
    } catch (failure) {
      setError(describeManagementError(failure));
      if (failure instanceof ApiError && failure.status === 401) session.revalidate();
    } finally {
      setBusy(false);
    }
  }

  const account = state.phase === "authenticated" ? state.account : undefined;
  return <main className="real-auth-page"><section className="real-auth-card manage-form" aria-label="Lời mời tham gia tổ chức">
    <h1>Lời mời tham gia tổ chức</h1>
    {accepted ? <>
      <p role="status">Bạn đã tham gia tổ chức{accepted.role ? ` với vai trò ${ROLE_LABELS[accepted.role]}` : ""}.</p>
      <Link to={workspaceEnabled() ? `/workspace${accepted.tenantId ? `?tenantId=${accepted.tenantId}` : ""}` : routes.account}>Vào không gian làm việc</Link>
    </> : !token ? <>
      <p>Không có lời mời nào đang chờ. Hãy mở lại đúng link trong email mời.</p>
      <Link to={routes.login}>Đến trang đăng nhập</Link>
    </> : account ? <>
      <p>Bạn đang đăng nhập bằng <strong>{account.email}</strong>. Lời mời chỉ dùng được cho đúng email được mời.</p>
      {error && <p role="alert" className="live-notice manage-error">{error}</p>}
      <Button variant="primary" disabled={busy} onClick={() => void accept(account.id)}>{busy ? "Đang xử lý…" : "Chấp nhận lời mời"}</Button>
      {error && <div className="manage-actions">
        <Button type="button" disabled={busy} onClick={() => { setError(""); void session.logout(); }}>Đăng nhập bằng tài khoản khác</Button>
        <Link to={workspaceEnabled() ? "/workspace" : routes.account} onClick={clearInvitation}>Bỏ lời mời này</Link>
      </div>}
    </> : state.phase === "checking" ? <p role="status">Đang kiểm tra phiên…</p> : <>
      <p>Hãy đăng nhập bằng email được mời. Đăng nhập xong bạn sẽ quay lại trang này.</p>
      <Link to={routes.login}>Đăng nhập</Link>
    </>}
  </section></main>;
}
