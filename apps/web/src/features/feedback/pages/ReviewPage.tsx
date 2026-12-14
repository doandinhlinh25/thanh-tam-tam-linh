import { useId, useRef, useState } from "react";
import { skipToken, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, EmptyState, Modal, PageHeading, Pagination, RatingBadge, SelectField, StatCard } from "../../../shared/ui/Primitives";
import type { Scope } from "../../workspace/api/workspaceApi.types";
import { ReadError } from "../../workspace/components/ReadError";
import { formatInstant, readOptions, workspaceKey } from "../../workspace/model/readQueries";
import { feedbackApi, type FeedbackApi, type Filters, type ReviewRef } from "../api/feedbackApi";

const emptyFilter = { q: "", student: "", rating: "", start: "", end: "" } as const;
const initialFilters: Filters = { q: "", student: "", rating: "", page: 1 };
function dayBoundary(value: string, next = false) {
  if (!value) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return null;
  const local = new Date(value + "T00:00:00");
  if (next) local.setHours(24, 0, 0, 0);
  // Crossing midnight or converting to UTC can move a valid local date outside the API's range.
  const year = local.getUTCFullYear();
  if (!Number.isFinite(year) || year < 1 || year > 9999) return null;
  return local.toISOString();
}

export function ReviewPage({ scope }: { scope: Scope }) {
  const [draft, setDraft] = useState<{ q: string; student: string; rating: Filters["rating"]; start: string; end: string }>(emptyFilter);
  const dateErrorId = useId();
  const from = dayBoundary(draft.start);
  const to = dayBoundary(draft.end, true);
  const reversed = !!from && !!to && from >= to;
  const invalidDates = from === null || to === null || reversed;
  const tooLong = [...draft.q].length > 100 || [...draft.student].length > 100;
  const [filters, setFilters] = useState<Filters>(initialFilters);
  const [selected, setSelected] = useState<ReviewRef | null>(null);
  const search = useRef<HTMLInputElement>(null);
  const client = useQueryClient();
  const listKey = workspaceKey(scope, "feedback", filters);
  const query = useQuery({ ...readOptions, queryKey: listKey,
    queryFn: ({ signal }) => feedbackApi.list(scope, filters, signal) });
  const data = query.data;
  const detail = useQuery({ ...readOptions, queryKey: workspaceKey(scope, "feedback-detail", selected),
    queryFn: selected ? ({ signal }) => feedbackApi.detail(scope, selected, signal) : skipToken });
  // A retry clears isError, but the list from before the failed read is still unsafe to show.
  const hideList = selected !== null && detail.errorUpdateCount > 0;
  function closeDetail() {
    if (hideList) {
      void client.resetQueries({ queryKey: listKey, exact: true });
      search.current?.focus(); // The original row and its button are gone.
    }
    setSelected(null);
  }
  function filter(changes: Partial<Filters>) {
    setSelected(null);
    setFilters({ ...filters, ...changes, page: 1 });
  }
  return <div className="page-stack live-feedback">
    <PageHeading title="Phản hồi học tập" description="Chỉ hiển thị những lượt hỏi đáp học viên đồng ý chia sẻ trong phạm vi bạn phụ trách."
      action={<Button icon="refresh" disabled={query.isFetching || query.isError} onClick={() => void query.refetch()}>Làm mới</Button>} />
    <form className="panel review-filters" aria-label="Bộ lọc phản hồi" onSubmit={event => {
      event.preventDefault();
      if (invalidDates || tooLong) return;
      filter({ q: draft.q.trim(), student: draft.student.trim(), rating: draft.rating, from, to });
    }}>
      <label>Tìm phản hồi<input ref={search} type="search" placeholder="Câu hỏi hoặc môn học" value={draft.q}
        onChange={e => setDraft({ ...draft, q: e.target.value })} /></label>
      <label>Mã học viên<input type="search" value={draft.student} onChange={e => setDraft({ ...draft, student: e.target.value })} /></label>
      <label>Đánh giá<SelectField value={draft.rating} onChange={e => {
        const rating = e.target.value;
        if (rating === "" || rating === "positive" || rating === "negative") setDraft({ ...draft, rating });
      }}>
        <option value="">Tất cả đánh giá</option><option value="positive">Tích cực</option><option value="negative">Chưa tốt</option>
      </SelectField></label>
      <label>Từ ngày<input type="date" min="0001-01-01" max="9999-12-31" value={draft.start}
        aria-invalid={from === null} aria-describedby={from === null ? dateErrorId : undefined}
        onChange={e => setDraft({ ...draft, start: e.target.value })} /></label>
      <label>Đến ngày<input type="date" min="0001-01-01" max="9999-12-31" value={draft.end}
        aria-invalid={to === null || reversed} aria-describedby={to === null || reversed ? dateErrorId : undefined}
        onChange={e => setDraft({ ...draft, end: e.target.value })} /></label>
      {invalidDates && <p id={dateErrorId} role="alert">{reversed ? "Ngày kết thúc phải bằng hoặc sau ngày bắt đầu." :
        "Nhập năm có 4 chữ số. Khoảng lọc sau khi đổi sang UTC phải nằm trong các năm 0001 đến 9999."}</p>}
      {tooLong && <p role="alert">Từ khóa và mã học viên tối đa 100 ký tự mỗi ô.</p>}
      <div className="feedback-actions">
        <Button type="submit" variant="primary" disabled={invalidDates || tooLong}>Áp dụng</Button>
        <Button type="button" onClick={() => { setDraft(emptyFilter); setSelected(null); setFilters(initialFilters); }}>Xóa bộ lọc</Button>
      </div>
    </form>
    {hideList ? null : query.isError ? <ReadError error={query.error} onRetry={() => void query.refetch()} /> : !data || query.isFetching ? <p role="status">Đang tải phản hồi…</p> : <>
      <div className="feedback-summary-grid">
        <StatCard label="Tổng phản hồi" value={String(data.total)} hint="" icon="feedback" tone="violet" />
        <StatCard label="Tích cực" value={String(data.positive)} hint="" icon="check" tone="green" />
        <StatCard label="Chưa tốt" value={String(data.negative)} hint="" icon="filter" tone="amber" />
        <StatCard label="Tỷ lệ tích cực" value={data.positiveRate === null ? "Chưa có dữ liệu" : data.positiveRate.toLocaleString("vi-VN", { style: "percent", maximumFractionDigits: 1 })} hint="" icon="feedback" tone="blue" />
      </div>
      <section className="panel" aria-label="Phản hồi đã chia sẻ">
        {!data.items.length ? <EmptyState title="Chưa có phản hồi phù hợp" description="Thử thay đổi bộ lọc hoặc chọn môn học khác." /> : <ul className="review-list">
          {data.items.map(item => <li key={item.id}>
            <div><span>{item.course} · {formatInstant(item.createdAt)}</span>
              <p>{item.question}</p><span>{item.student}</span></div>
            <RatingBadge positive={item.rating === "positive"} />
            <Button type="button" icon="eye" onClick={() => setSelected({ id: item.id, courseId: item.courseId })}>Xem chi tiết</Button>
          </li>)}
        </ul>}
        {data.page === 10000 ? <Button onClick={() => filter({})}>Về trang đầu</Button> : data.items.length > 0 ? <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPageChange={page => { setSelected(null); setFilters({ ...filters, page }); }} />
          : data.page > 1 && <Button onClick={() => filter({})}>Về trang đầu</Button>}
      </section>
    </>}
    {selected && <Modal open title="Chi tiết phản hồi" size="large" onClose={closeDetail}>
      {detail.isError ? <ReadError error={detail.error} onRetry={() => void detail.refetch()} /> : !detail.data || detail.isFetching
        ? <p role="status">Đang kiểm tra quyền xem…</p> : <ReviewDetail data={detail.data} />}
    </Modal>}
  </div>;
}

function ReviewDetail({ data }: { data: Awaited<ReturnType<FeedbackApi["detail"]>> }) {
  return <div className="review-detail live-detail">
        <div><RatingBadge positive={data.rating === "positive"} /> <strong>{data.course}</strong></div>
        <p>{data.student}<br />{data.sharedAt && <>Chia sẻ lúc {formatInstant(data.sharedAt)}</>}</p>
        <h3>Câu hỏi</h3><p className="quote-box">{data.question}</p>
        <h3>Câu trả lời AI</h3><p>{data.answer}</p>
        <h3>Nguồn trích dẫn khi trả lời</h3><p>{data.source}</p>
        <h3>Phân loại</h3><p>{data.reason || (data.category === "unknown" ? "Chưa phân loại" : data.category)}</p>
        <h3>Nhận xét của học viên</h3><p>{data.comment || "Không có nhận xét."}</p>
      </div>;
}
