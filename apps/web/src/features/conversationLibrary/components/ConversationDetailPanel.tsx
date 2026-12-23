import { useEffect, useRef, useState, type FormEvent } from "react";
import type { CourseSummary } from "../../workspace/api/workspaceApi.types";
import type {
  ConversationPatchInput,
  ConversationSummary,
  ExportFormat,
} from "../api/conversationLibraryApi.types";
import { MAX_TITLE_LENGTH, validateConversationTitle } from "../model/validation";
import { ConversationErrorBanner } from "./ConversationErrorBanner";

interface ConversationDetailPanelProps {
  detail: ConversationSummary | undefined;
  coursesById: Map<string, CourseSummary>;
  isLoading: boolean;
  detailError: unknown;
  detailCooldownUntil?: number;
  actionError: unknown;
  actionNotice?: string;
  cooldownUntil?: number;
  isBusy: boolean;
  onRetryDetail: () => void;
  onDismissActionError: () => void;
  onPatch: (input: ConversationPatchInput) => Promise<boolean>;
  onExport: (format: ExportFormat) => Promise<void>;
  onClose: () => void;
}

function formatDateTime(iso: string | null): string {
  if (!iso) return "Chưa có";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("vi-VN");
}

export function ConversationDetailPanel({
  detail,
  coursesById,
  isLoading,
  detailError,
  detailCooldownUntil,
  actionError,
  actionNotice,
  cooldownUntil,
  isBusy,
  onRetryDetail,
  onDismissActionError,
  onPatch,
  onExport,
  onClose,
}: ConversationDetailPanelProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const lastConversationIdRef = useRef<string | undefined>(undefined);
  const [titleInput, setTitleInput] = useState(detail?.title ?? "");
  const [titleError, setTitleError] = useState<string>();
  const [isCoolingDown, setIsCoolingDown] = useState<boolean>(() =>
    Boolean(cooldownUntil && cooldownUntil > Date.now()),
  );

  useEffect(() => {
    if (!cooldownUntil || cooldownUntil <= Date.now()) {
      setIsCoolingDown(false);
      return;
    }
    setIsCoolingDown(true);
    const delay = Math.max(cooldownUntil - Date.now(), 0);
    const timer = window.setTimeout(() => setIsCoolingDown(false), delay + 25);
    return () => window.clearTimeout(timer);
  }, [cooldownUntil]);

  useEffect(() => {
    if (detail?.conversationId !== lastConversationIdRef.current) {
      lastConversationIdRef.current = detail?.conversationId;
      setTitleInput(detail?.title ?? "");
      setTitleError(undefined);
    }
  }, [detail?.conversationId, detail?.title]);

  useEffect(() => {
    if (detail?.conversationId) {
      headingRef.current?.focus();
    }
  }, [detail?.conversationId]);

  const actionsDisabled = isBusy || isCoolingDown;

  async function handleRenameSubmit(event: FormEvent) {
    event.preventDefault();
    if (!detail || actionsDisabled) return;
    const checked = validateConversationTitle(titleInput, detail.title);
    if (!checked.ok) {
      setTitleError(checked.message);
      return;
    }
    setTitleError(undefined);
    const ok = await onPatch({ revision: detail.revision, title: checked.value });
    if (ok) {
      setTitleInput(checked.value);
    }
  }

  if (isLoading) {
    return (
      <section className="panel" aria-label="Chi tiết hội thoại">
        <p role="status">Đang tải chi tiết hội thoại…</p>
      </section>
    );
  }

  if (detailError) {
    return (
      <section className="panel" aria-label="Chi tiết hội thoại">
        <div className="conversation-item-top" style={{ marginBottom: "0.75rem" }}>
          <h3 style={{ margin: 0 }}>Chi tiết hội thoại</h3>
          <button type="button" className="button" onClick={onClose}>
            Đóng chi tiết
          </button>
        </div>
        <ConversationErrorBanner
          error={detailError}
          cooldownUntil={detailCooldownUntil}
          onRetry={onRetryDetail}
        />
      </section>
    );
  }

  if (!detail) {
    return (
      <section className="panel" aria-label="Chi tiết hội thoại">
        <p className="muted-copy">
          Chọn một hội thoại trong danh sách để xem chi tiết, đổi tên, ghim, lưu trữ hoặc xuất file.
        </p>
      </section>
    );
  }

  const course = detail.courseId ? coursesById.get(detail.courseId) : undefined;
  const courseLabel = detail.courseId
    ? course
      ? `${course.code} · ${course.name}`
      : "Môn học không còn khả dụng"
    : "Không gắn môn học";

  return (
    <section className="panel" aria-label="Chi tiết hội thoại">
      <div className="conversation-item-top">
        <h3 ref={headingRef} tabIndex={-1} style={{ margin: 0 }}>
          {detail.title && detail.title.trim() ? detail.title : "Hội thoại chưa đặt tên"}
        </h3>
        <button type="button" className="button" onClick={onClose}>
          Đóng chi tiết
        </button>
      </div>

      {actionNotice && (
        <p className="conversation-status-banner" role="status" style={{ marginTop: "0.75rem" }}>
          {actionNotice}
        </p>
      )}

      {Boolean(actionError) && (
        <div style={{ marginTop: "0.75rem" }}>
          <ConversationErrorBanner
            error={actionError}
            cooldownUntil={cooldownUntil}
            onDismiss={onDismissActionError}
          />
        </div>
      )}

      <dl className="conversation-detail-meta">
        <dt>Môn học</dt>
        <dd>{courseLabel}</dd>
        <dt>Trạng thái</dt>
        <dd>
          {detail.pinned ? "Đã ghim" : "Chưa ghim"} ·{" "}
          {detail.archived ? "Đã lưu trữ" : "Đang hoạt động"}
        </dd>
        <dt>Tạo lúc</dt>
        <dd>{formatDateTime(detail.createdAt)}</dd>
        <dt>Cập nhật lúc</dt>
        <dd>{formatDateTime(detail.updatedAt)}</dd>
        <dt>Tin nhắn cuối</dt>
        <dd>{formatDateTime(detail.lastMessageAt)}</dd>
      </dl>
      <details className="technical-details">
        <summary>Thông tin kỹ thuật</summary>
        <dl className="conversation-detail-meta">
          <dt>Mã hội thoại</dt><dd>{detail.conversationId}</dd>
          <dt>Phạm vi nguồn</dt><dd>{detail.sourceScope}</dd>
          <dt>Phiên bản metadata (revision)</dt><dd>{detail.revision}</dd>
        </dl>
      </details>

      <form className="conversation-rename-form" onSubmit={handleRenameSubmit}>
        <label htmlFor="conv-rename-input">Đổi tiêu đề hội thoại</label>
        <div className="conversation-rename-row">
          <input
            id="conv-rename-input"
            type="text"
            value={titleInput}
            maxLength={MAX_TITLE_LENGTH + 20}
            aria-invalid={Boolean(titleError) || undefined}
            disabled={actionsDisabled}
            onChange={(event) => {
              setTitleInput(event.target.value);
              if (titleError) setTitleError(undefined);
            }}
          />
          <button type="submit" className="button button-primary" disabled={actionsDisabled}>
            {isBusy ? "Đang lưu…" : "Lưu tên mới"}
          </button>
        </div>
        {titleError && (
          <p role="alert" style={{ margin: 0, color: "#991b1b" }}>
            {titleError}
          </p>
        )}
      </form>

      <div className="conversation-detail-actions">
        <button
          type="button"
          className="button"
          disabled={actionsDisabled}
          onClick={() => void onPatch({ revision: detail.revision, pinned: !detail.pinned })}
        >
          {detail.pinned ? "Bỏ ghim" : "Ghim hội thoại"}
        </button>

        <button
          type="button"
          className="button"
          disabled={actionsDisabled}
          onClick={() => void onPatch({ revision: detail.revision, archived: !detail.archived })}
        >
          {detail.archived ? "Khôi phục" : "Lưu trữ"}
        </button>

        <button
          type="button"
          className="button"
          disabled={actionsDisabled}
          onClick={() => void onExport("json")}
        >
          Xuất JSON
        </button>

        <button
          type="button"
          className="button"
          disabled={actionsDisabled}
          onClick={() => void onExport("txt")}
        >
          Xuất TXT
        </button>
      </div>
    </section>
  );
}
