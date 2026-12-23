import { Button, Modal } from "../../../shared/ui/Primitives";

interface Props {
  /** Title of the conversation awaiting confirmation; null keeps the dialog closed. */
  title: string | null;
  busy: boolean;
  error: string;
  onConfirm: () => void;
  onClose: () => void;
}

export function DeleteConversationDialog({ title, busy, error, onConfirm, onClose }: Props) {
  return (
    <Modal open={title !== null} title="Xóa cuộc trò chuyện" onClose={onClose}>
      <p>Xóa “{title}” cùng toàn bộ câu hỏi, câu trả lời và đánh giá trong đó? Không thể hoàn tác. Tài liệu môn học không bị xóa.</p>
      {error && <p role="alert" className="chat-dialog-error">{error}</p>}
      <div className="chat-dialog-actions">
        <Button onClick={onClose} disabled={busy}>Hủy</Button>
        <Button variant="primary" className="chat-danger" onClick={onConfirm} disabled={busy}>{busy ? "Đang xóa…" : "Xóa"}</Button>
      </div>
    </Modal>
  );
}
