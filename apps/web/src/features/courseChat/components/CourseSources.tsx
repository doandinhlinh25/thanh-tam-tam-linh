import { useQuery } from "@tanstack/react-query";
import { workspaceApi } from "../../workspace/api/workspaceApi";
import type { DocumentMetadata } from "../../workspace/api/workspaceApi.types";
import { isProcessing, readOptions, usePageVisible, workspaceKey } from "../../workspace/model/readQueries";

interface Props {
  userId: string;
  tenantId: string;
  courseId: string;
  /** Fills the composer with a question about one ready document. */
  onSuggest: (question: string) => void;
  showSuggestions: boolean;
}

const PAGE = { q: "", status: "", page: 1, pageSize: 100 } as const;

/** Which documents the assistant can draw on right now. Read errors hide the panel: asking still works. */
export function CourseSources({ userId, tenantId, courseId, onSuggest, showSuggestions }: Props) {
  const visible = usePageVisible();
  const scope = { userId, tenantId, courseId };
  const documents = useQuery({
    ...readOptions,
    queryKey: workspaceKey(scope, "chat-sources", PAGE),
    queryFn: ({ signal }) => workspaceApi.documents(scope, PAGE, signal),
    refetchInterval: q => visible && q.state.data?.items.some(item => isProcessing(item.uiStatus)) ? 5000 : false,
    refetchIntervalInBackground: false,
  });
  if (!documents.isSuccess) return null;

  const items = documents.data.items;
  const ready = items.filter(item => item.uiStatus === "completed");
  const working = items.filter(item => isProcessing(item.uiStatus)).length;
  const more = documents.data.total > items.length;

  if (ready.length === 0) {
    return (
      <div className="chat-sources-bar chat-sources-empty" role="status">
        {working > 0
          ? `Môn này có ${working} tài liệu đang xử lý. Trợ lý sẽ trả lời được khi tài liệu xử lý xong.`
          : "Môn này chưa có tài liệu nào xử lý xong nên trợ lý chưa trả lời được. Hãy nhờ giảng viên tải tài liệu lên."}
      </div>
    );
  }

  return (
    <div className="chat-sources-bar">
      <details>
        <summary>
          Dựa trên {ready.length}{more ? "+" : ""} tài liệu đã sẵn sàng
          {working > 0 && <span className="chat-sources-working"> · {working} đang xử lý</span>}
        </summary>
        <ul>{ready.map(item => <li key={item.id}>{item.fileName}</li>)}</ul>
      </details>
      {showSuggestions && (
        <div className="chat-suggestions" role="group" aria-label="Gợi ý">
          {ready.slice(0, 3).map((item: DocumentMetadata) => {
            const question = `Tài liệu "${item.fileName.replace(/\.pdf$/i, "")}" trình bày những nội dung chính nào?`;
            return <button key={item.id} type="button" onClick={() => onSuggest(question)}>{question}</button>;
          })}
        </div>
      )}
    </div>
  );
}
