import { useState } from "react";
import { Button, Modal } from "../../../shared/ui/Primitives";

export interface TenantProps {
  userId: string;
  userName: string;
  tenant: { id: string; name: string; role: "tenant_owner" | "tenant_admin" | "lecturer" | "student" };
}

export function Feedback({ error, notice }: { error: string; notice: string }) {
  return <>
    {error && <p className="live-notice manage-error" role="alert">{error}</p>}
    {notice && <p className="manage-success" role="status">{notice}</p>}
  </>;
}

/** Confirmation for actions that take access or data away. */
export function ConfirmDialog({ title, message, confirmLabel, open, busy, onConfirm, onClose }: {
  title: string; message: string; confirmLabel: string; open: boolean; busy: boolean; onConfirm: () => void; onClose: () => void;
}) {
  return <Modal open={open} title={title} onClose={onClose}>
    <div className="manage-form">
      <p>{message}</p>
      <div className="manage-actions">
        <Button type="button" onClick={onClose} disabled={busy}>Hủy</Button>
        <Button type="button" variant="danger" onClick={onConfirm} disabled={busy}>{confirmLabel}</Button>
      </div>
    </div>
  </Modal>;
}

/** Account ids are how members are added today, so they are easy to copy. */
export function CopyId({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return <button type="button" className="manage-copy" title={value} onClick={() => {
    void navigator.clipboard?.writeText(value).then(() => setCopied(true));
  }}>{copied ? "Đã chép" : "Chép mã"}</button>;
}
