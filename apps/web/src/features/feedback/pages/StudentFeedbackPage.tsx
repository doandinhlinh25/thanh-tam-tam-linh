import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button, EmptyState, PageHeading, SelectField } from "../../../shared/ui/Primitives";
import { sampleQuestion } from "../model/feedbackIntent";
import type { CourseSummary, Scope } from "../../workspace/api/workspaceApi.types";
import { ReadError } from "../../workspace/components/ReadError";
import { formatInstant, readOptions, workspaceKey } from "../../workspace/model/readQueries";
import { feedbackApi, type Conversation } from "../api/feedbackApi";
import { AnswerFeedback } from "../components/AnswerFeedback";

function CursorNav({ cursors, next, change }: { cursors: string[]; next: string | null; change: (values: string[]) => void }) {
  if (!next && !cursors.length) return null;
  return <div className="live-filters">
    <Button disabled={!cursors.length} onClick={() => change(cursors.slice(0, -1))}>Trang trước</Button>
    <Button disabled={!next} onClick={() => next && change([...cursors, next])}>Trang sau</Button>
  </div>;
}

export function StudentFeedbackPage({ scope, courses = [] }: { scope: Scope; courses?: CourseSummary[] }) {
  const [cursors, setCursors] = useState<string[]>([]);
  const [threadId, setThreadId] = useState("");
  const cursor = cursors.at(-1) ?? "";
  const query = useQuery({ ...readOptions, queryKey: workspaceKey(scope, "conversations", cursor),
    queryFn: ({ signal }) => feedbackApi.conversations(scope, cursor, signal) });
  const thread = query.data?.items.find(item => item.id === threadId);
  return <div className="page-stack live-feedback">
    <PageHeading title="Đánh giá câu trả lời" description="Chọn một cuộc hội thoại của bạn để gửi hoặc cập nhật phản hồi cho từng câu trả lời AI." />
    {query.isError ? <ReadError error={query.error} onRetry={() => void query.refetch()} /> : !query.data ? <p role="status">Đang tải hội thoại…</p> : <>
      <section className="panel live-scope">
        {!query.data.items.length ? <EmptyState title="Chưa có hội thoại" description="Bạn có thể chọn môn khác để xem các hội thoại đã lưu." /> : <>
          <label htmlFor="feedback-thread">Hội thoại</label>
          <SelectField id="feedback-thread" value={threadId} onChange={e => setThreadId(e.target.value)}>
            <option value="">Chọn hội thoại</option>
            {query.data.items.map((item, index) => <option key={item.id} value={item.id}>{item.title || "Hội thoại " + (index + 1)}</option>)}
          </SelectField>
        </>}
        <CursorNav cursors={cursors} next={query.data.next} change={values => { setCursors(values); setThreadId(""); }} />
      </section>
      {thread && <Thread key={thread.id} scope={scope} thread={thread} courseName={courses.find(course => course.id === thread.courseId)?.name} />}
    </>}
  </div>;
}

function Thread({ scope, thread, courseName }: { scope: Scope; thread: Conversation; courseName?: string }) {
  const [cursors, setCursors] = useState<string[]>([]);
  const cursor = cursors.at(-1) ?? "";
  const query = useQuery({ ...readOptions, queryKey: workspaceKey(scope, "messages", [thread.id, cursor]),
    queryFn: ({ signal }) => feedbackApi.messages(scope, thread, cursor, signal) });
  if (query.isError) return <ReadError error={query.error} onRetry={() => void query.refetch()} />;
  if (!query.data) return <p role="status">Đang tải nội dung…</p>;
  const messages = query.data.items;
  return <section className="panel feedback-thread" aria-label="Nội dung hội thoại">
    {!query.data.items.length && <EmptyState title="Chưa có tin nhắn" description="Chọn hội thoại khác để đánh giá." />}
    {query.data.items.map(message => <article key={message.id}>
      <h2>{message.role === "assistant" ? "Trợ lý AI" : "Bạn"} <small>{formatInstant(message.createdAt)}</small></h2>
      {message.status === "insufficient_evidence" && <strong>Chưa đủ bằng chứng</strong>}
      <p>{message.content}</p>
      {message.citations.map((citation, index) => <details key={index}>
        <summary>{citation.name} · tr. {citation.first}{citation.last !== citation.first && "–" + citation.last}</summary>
        <p>{citation.snippet}</p>
      </details>)}
      {message.role === "assistant" && <AnswerFeedback scope={scope} thread={thread} message={message}
        courseName={courseName} question={sampleQuestion(scope, thread, message, messages)} />}
    </article>)}
    <CursorNav cursors={cursors} next={query.data.next} change={setCursors} />
  </section>;
}
