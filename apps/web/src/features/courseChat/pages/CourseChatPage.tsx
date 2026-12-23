import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent, type KeyboardEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuthSession } from "../../auth/model/AuthSessionProvider";
import { workspaceApi } from "../../workspace/api/workspaceApi";
import type { CourseSummary, TenantSummary } from "../../workspace/api/workspaceApi.types";
import { readOptions } from "../../workspace/model/readQueries";
import { ReadError } from "../../workspace/components/ReadError";
import { isAborted } from "../../../shared/api/httpTransport";
import { ApiError } from "../../../shared/api/apiError";
import { Button, EmptyState, LoadingSkeleton, SelectField } from "../../../shared/ui/Primitives";
import { Icon } from "../../../shared/ui/Icon";
import { courseChatApi as defaultApi, MAX_QUESTION_LENGTH } from "../api/courseChatApi";
import type { AnswerFeedback, ConversationSummary, CourseChatApi } from "../api/courseChatApi.types";
import { describeChatError, describeDeleteError, formatWait } from "../model/chatErrors";
import { chatStore, type ChatView } from "../model/chatStore";
import { uuidV4 } from "../model/uuid";
import { MessageBubble, type ThreadMessage } from "../components/ChatMessages";
import { DeleteConversationDialog } from "../components/DeleteConversationDialog";
import { CourseSources } from "../components/CourseSources";
import "../components/courseChat.css";

interface Props {
  userId: string;
  tenant: TenantSummary;
  api?: CourseChatApi;
  coursesOverride?: CourseSummary[];
}

const historyKey = (userId: string, tenantId: string, courseId: string) => ["courseChat", userId, tenantId, courseId, "conversations"] as const;

function formatWhen(iso: string | null) {
  if (!iso) return "";
  return new Date(iso).toLocaleString("vi-VN", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
}

export default function CourseChatPage({ userId, tenant, api = defaultApi, coursesOverride }: Props) {
  const { session } = useAuthSession();
  const queryClient = useQueryClient();
  const courses = useQuery({
    ...readOptions,
    queryKey: ["courseChat", userId, tenant.id, "courses"],
    queryFn: ({ signal }) => workspaceApi.courses(tenant.id, 1, signal),
    enabled: !coursesOverride,
  });
  const courseList = coursesOverride ?? courses.data?.courses;
  const owner = useMemo(() => ({ userId, tenantId: tenant.id }), [userId, tenant.id]);
  const { courseId, activeId, thread: local, draft, ratings, pending, failure } = useSyncExternalStore(chatStore.subscribe, () => chatStore.get(owner));
  const update = (patch: Partial<ChatView>) => chatStore.update(owner, patch);
  useEffect(() => {
    if (!courseList) return;
    // A remembered course the user no longer has must not be queried.
    if (courseId && !courseList.some(item => item.id === courseId)) chatStore.update(owner, { courseId: "", activeId: null });
    else if (!courseId && courseList.length === 1) chatStore.update(owner, { courseId: courseList[0].id });
  }, [owner, courseId, courseList]);

  const [doomed, setDoomed] = useState<ConversationSummary | null>(null);
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const threadEnd = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!pending && !failure?.retryAt) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [pending, failure?.retryAt]);

  const history = useQuery({
    ...readOptions,
    queryKey: historyKey(userId, tenant.id, courseId),
    queryFn: ({ signal }) => api.conversations(tenant.id, courseId, undefined, signal),
    enabled: Boolean(courseId),
  });
  const showingLocal = local.conversationId === activeId;
  const detail = useQuery({
    ...readOptions,
    queryKey: ["courseChat", userId, tenant.id, "conversation", activeId],
    queryFn: ({ signal }) => api.conversation(tenant.id, activeId!, signal),
    enabled: Boolean(activeId) && !showingLocal,
  });

  // A remembered conversation may have been deleted since.
  useEffect(() => {
    if (detail.error instanceof ApiError && detail.error.status === 404) chatStore.update(owner, { activeId: null });
  }, [owner, detail.error]);

  const messages: ThreadMessage[] = useMemo(() => {
    if (showingLocal) return local.messages;
    return (detail.data?.messages ?? []).map(m => ({ key: m.messageId, role: m.role, content: m.content, status: m.status, citations: m.citations, feedback: m.feedback }));
  }, [showingLocal, local.messages, detail.data]);

  useEffect(() => { threadEnd.current?.scrollIntoView?.({ block: "end" }); }, [messages.length, pending]);

  const resetThread = (nextId: string | null) => {
    if (pending) return;
    update({ activeId: nextId, thread: { conversationId: null, messages: [] }, failure: null });
  };

  async function remove() {
    const target = doomed;
    if (!target || removing) return;
    setRemoving(true);
    setRemoveError("");
    try {
      await session.withCsrf(userId, csrfToken => api.deleteConversation(tenant.id, target.conversationId, csrfToken));
    } catch (error) {
      // Already gone counts as deleted.
      if (!(error instanceof ApiError && error.status === 404)) {
        setRemoveError(describeDeleteError(error));
        setRemoving(false);
        if (error instanceof ApiError && error.status === 401) void session.revalidate();
        return;
      }
    }
    if (chatStore.get(owner).activeId === target.conversationId) {
      chatStore.update(owner, { activeId: null, thread: { conversationId: null, messages: [] }, failure: null });
    }
    await queryClient.invalidateQueries({ queryKey: historyKey(userId, tenant.id, courseId) });
    setDoomed(null);
    setRemoving(false);
  }

  async function rate(messageId: string, feedback: AnswerFeedback) {
    try {
      await session.withCsrf(userId, csrfToken => api.sendFeedback(tenant.id, messageId, feedback, csrfToken));
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) void session.revalidate();
      throw error;
    }
    chatStore.update(owner, { ratings: { ...chatStore.get(owner).ratings, [messageId]: feedback } });
  }

  const cooling = failure?.retryAt !== undefined && failure.retryAt > now;
  const question = draft.trim();
  const tooLong = draft.length > MAX_QUESTION_LENGTH;
  const canSend = Boolean(courseId) && !pending && !cooling && question.length > 0 && !tooLong && (showingLocal || detail.isSuccess || !activeId);

  async function send() {
    if (!canSend) return;
    // Resending the very same failed question reuses its key, so the server can never answer it twice.
    const key = failure && failure.retryable && failure.question === question ? failure.key : uuidV4();
    const base = messages;
    const userMessage: ThreadMessage = { key: `local-${key}`, role: "user", content: question, status: null, citations: [] };
    update({ failure: null, pending: { question, key, startedAt: Date.now() }, thread: { conversationId: activeId, messages: [...base, userMessage] } });
    // Writes go to the store, not to this component, which may be remounted before the answer arrives.
    const abort = chatStore.startRequest(owner);
    try {
      const answer = await session.withCsrf(userId, csrfToken => api.ask({
        tenantId: tenant.id, courseId, question, idempotencyKey: key, csrfToken,
        ...(activeId ? { conversationId: activeId } : {}),
      }, abort.signal));
      const reply: ThreadMessage = { key: answer.messageId, role: "assistant", content: answer.answer, status: answer.status, citations: answer.citations };
      if (abort.signal.aborted) return;
      update({
        pending: null,
        thread: { conversationId: answer.conversationId, messages: [...base, userMessage, reply] },
        activeId: answer.conversationId,
        ...(chatStore.get(owner).draft.trim() === question ? { draft: "" } : {}),
      });
      void queryClient.invalidateQueries({ queryKey: historyKey(userId, tenant.id, courseId) });
    } catch (error) {
      if (abort.signal.aborted || isAborted(error) || (error instanceof ApiError && error.kind === "aborted")) return;
      update({ pending: null, thread: { conversationId: activeId, messages: base }, failure: { ...describeChatError(error), question, key } });
      if (error instanceof ApiError && error.status === 401) void session.revalidate();
    } finally {
      input.current?.focus();
    }
  }

  const onSubmit = (event: FormEvent) => { event.preventDefault(); void send(); };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send(); }
  };

  if (!coursesOverride && courses.isError) return <ReadError error={courses.error} onRetry={() => void courses.refetch()} />;
  if (!courseList) return <LoadingSkeleton label="Đang tải môn học…" lines={2} />;
  if (courseList.length === 0) return <EmptyState title="Chưa có môn học" description="Bạn chưa được thêm vào môn học nào nên chưa thể hỏi đáp." />;

  const elapsed = pending ? Math.max(0, Math.floor((now - pending.startedAt) / 1000)) : 0;
  const waitSeconds = cooling ? Math.ceil((failure!.retryAt! - now) / 1000) : 0;
  const course = courseList.find(item => item.id === courseId);

  return (
    <div className="chat-page">
      <aside className="chat-history" aria-label="Cuộc trò chuyện">
        <label htmlFor="chat-course">Môn học</label>
        <SelectField id="chat-course" value={courseId} disabled={Boolean(pending)} onChange={event => update({ courseId: event.target.value, activeId: null, thread: { conversationId: null, messages: [] }, failure: null })}>
          <option value="" hidden>Chọn môn học</option>
          {courseList.map(item => <option key={item.id} value={item.id}>{item.code} · {item.name}</option>)}
        </SelectField>
        <Button variant="primary" icon="plus" disabled={!courseId || Boolean(pending)} onClick={() => { resetThread(null); update({ draft: "" }); input.current?.focus(); }}>Cuộc trò chuyện mới</Button>
        {courseId && (history.isError ? <ReadError error={history.error} onRetry={() => void history.refetch()} />
          : history.isPending ? <LoadingSkeleton label="Đang tải lịch sử…" lines={3} />
          : history.data.items.length === 0 ? <p className="muted-copy">Chưa có cuộc trò chuyện nào trong môn này.</p>
          : <ul className="chat-history-list">
              {history.data.items.map(item => (
                <li key={item.conversationId}>
                  <button type="button" aria-current={item.conversationId === activeId ? "true" : undefined} disabled={Boolean(pending)} onClick={() => resetThread(item.conversationId)}>
                    <strong>{item.title || "Cuộc trò chuyện chưa đặt tên"}</strong>
                    <small>{formatWhen(item.lastMessageAt ?? item.updatedAt)}</small>
                  </button>
                  <button type="button" className="chat-history-delete" aria-label={`Xóa cuộc trò chuyện: ${item.title || "chưa đặt tên"}`} title="Xóa" disabled={Boolean(pending)} onClick={() => { setRemoveError(""); setDoomed(item); }}>
                    <Icon name="trash" size={15} />
                  </button>
                </li>
              ))}
            </ul>)}
      </aside>

      <section className="chat-main" aria-label="Hỏi đáp với tài liệu môn học">
        <header className="chat-main-head">
          <h1>{course ? `Hỏi đáp · ${course.code}` : "Hỏi đáp AI"}</h1>
          <p>Câu hỏi kiến thức chỉ được trả lời dựa trên tài liệu chính thức đã xử lý xong của môn học và luôn kèm nguồn trích dẫn.</p>
        </header>
        {courseId && <CourseSources key={courseId} userId={userId} tenantId={tenant.id} courseId={courseId}
          showSuggestions={!activeId && messages.length === 0 && !pending}
          onSuggest={question => { update({ draft: question }); input.current?.focus(); }} />}

        <div className="chat-thread" aria-live="polite" aria-busy={Boolean(pending) || detail.isFetching}>
          {!courseId ? <EmptyState title="Chọn môn học" description="Chọn một môn học để bắt đầu hỏi đáp." />
            : activeId && !showingLocal && detail.isError ? <ReadError error={detail.error} onRetry={() => void detail.refetch()} />
            : activeId && !showingLocal && detail.isPending ? <LoadingSkeleton label="Đang mở cuộc trò chuyện…" lines={4} />
            : messages.length === 0 && !pending ? (activeId
              ? <EmptyState title="Chưa có tin nhắn" description="Cuộc trò chuyện này chưa có tin nhắn nào. Bạn có thể đặt câu hỏi để tiếp tục." />
              : <EmptyState title="Bắt đầu cuộc trò chuyện" description="Đặt câu hỏi về nội dung tài liệu của môn học, ví dụ: “Chương 1 giới thiệu những gì?”" />)
            : messages.map(message => <MessageBubble key={message.key} message={message} feedback={ratings[message.key]} onRate={rate} />)}
          {pending && (
            <div className="chat-msg chat-msg-ai chat-msg-pending" role="status">
              <span className="chat-dots" aria-hidden="true"><i /><i /><i /></span>
              <span>Đang tìm trong tài liệu và soạn câu trả lời… {elapsed}s</span>
              {elapsed >= 15 && <small>Mô hình đang phản hồi chậm, có thể mất tới 1 phút.</small>}
            </div>
          )}
          <div ref={threadEnd} />
        </div>

        {failure && (
          <div className="chat-error" role="alert">
            <p>{failure.message}</p>
            {failure.retryable && failure.question === question && (
              <Button onClick={() => void send()} disabled={!canSend}>{cooling ? `Gửi lại sau ${formatWait(waitSeconds)}` : "Gửi lại"}</Button>
            )}
          </div>
        )}

        <form className="chat-composer" onSubmit={onSubmit}>
          <label htmlFor="chat-question" className="sr-only">Câu hỏi</label>
          <textarea id="chat-question" ref={input} rows={2} value={draft} disabled={!courseId}
            placeholder={courseId ? "Nhập câu hỏi về tài liệu môn học… (Enter để gửi, Shift+Enter để xuống dòng)" : "Chọn môn học trước"}
            aria-invalid={tooLong || undefined} aria-describedby="chat-question-count"
            onChange={event => update({ draft: event.target.value })} onKeyDown={onKeyDown} />
          <div className="chat-composer-foot">
            <span id="chat-question-count" className={tooLong ? "chat-count-over" : ""}>{draft.length}/{MAX_QUESTION_LENGTH}</span>
            <Button type="submit" variant="primary" icon="arrow" disabled={!canSend}>{pending ? "Đang gửi…" : "Gửi"}</Button>
          </div>
        </form>
      </section>

      <DeleteConversationDialog title={doomed ? doomed.title || "Cuộc trò chuyện chưa đặt tên" : null} busy={removing} error={removeError}
        onConfirm={() => void remove()} onClose={() => { if (!removing) setDoomed(null); }} />
    </div>
  );
}
