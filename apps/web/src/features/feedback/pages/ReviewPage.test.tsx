import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AuthSessionProvider } from "../../auth/model/AuthSessionProvider";
import { renderApp } from "../../../test/renderApp";
import { courseId, failure, shared, tenantId } from "../../../test/workspaceFixtures";
import { emptyReviews, review, reviewPage } from "../../../test/feedbackFixtures";
import { ReviewPage } from "./ReviewPage";

function open() {
  const fetcher = vi.fn(async (_url: URL) => new Response(JSON.stringify(shared(reviewPage))));
  vi.stubGlobal("fetch", fetcher);
  renderApp(<AuthSessionProvider enabled={false}><ReviewPage scope={{ courseId, tenantId, userId: "lecturer" }} /></AuthSessionProvider>, "/workspace/feedback");
  return fetcher;
}
afterEach(() => { vi.unstubAllGlobals(); });
it("applies a local inclusive date range to the API as half-open and shows missing rate", async () => {
  const fetcher = open(); await screen.findByText(review.question);
  const set = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  set("Từ ngày", "2026-12-13"); set("Đến ngày", "2026-12-12");
  expect(screen.getByText("Áp dụng")).toBeDisabled();
  set("Đến ngày", "2026-12-13"); set("Mã học viên", "123"); set("Tìm phản hồi", "Học");
  fetcher.mockResolvedValueOnce(new Response(JSON.stringify(shared(emptyReviews))));
  fireEvent.click(screen.getByText("Áp dụng"));
  await screen.findByText("Chưa có dữ liệu");
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(Object.fromEntries(fetcher.mock.calls[1][0].searchParams)).toMatchObject({ student: "123", q: "Học", page: "1",
    from: new Date(2026, 11, 13).toISOString(), to: new Date(2026, 11, 14).toISOString() });
});
it.each(["Từ ngày", "Đến ngày"])("rejects an extended year in %s and accepts a correction", async label => {
  const fetcher = open(); await screen.findByText(review.question);
  const field = screen.getByLabelText(label);
  fireEvent.change(field, { target: { value: "20266-12-13" } });
  expect(field).toHaveAttribute("aria-invalid", "true");
  expect(field).toHaveAccessibleDescription(/năm/i);
  expect(screen.getByText("Áp dụng")).toBeDisabled();
  fireEvent.submit(screen.getByRole("form", { name: "Bộ lọc phản hồi" }));
  expect(fetcher).toHaveBeenCalledTimes(1);
  fireEvent.change(field, { target: { value: "2026-12-13" } });
  expect(screen.queryByRole("alert")).toBeNull();
  fireEvent.click(screen.getByText("Áp dụng"));
  await screen.findByText(review.question);
  expect(fetcher).toHaveBeenCalledTimes(2);
});
it("rechecks visibility on each open and clears revoked content", async () => {
  const fetcher = open();
  const button = await screen.findByText("Xem chi tiết");
  fetcher.mockResolvedValueOnce(new Response(JSON.stringify(shared(review))));
  fireEvent.click(button); await screen.findByText(review.answer);
  fireEvent.click(screen.getByLabelText("Đóng hộp thoại"));
  fetcher.mockResolvedValueOnce(new Response(JSON.stringify(failure("RESOURCE_NOT_FOUND")), { status: 404 }));
  fireEvent.click(screen.getByText("Xem chi tiết"));
  expect(await screen.findByRole("alert")).toHaveTextContent("Không tìm thấy");
  expect(screen.queryByText(review.answer)).toBeNull();
  expect(screen.queryByText(review.question)).toBeNull();
  fetcher.mockResolvedValueOnce(new Response(JSON.stringify(shared(emptyReviews))));
  fireEvent.click(screen.getByLabelText("Đóng hộp thoại"));
  await waitFor(() => expect(screen.queryByText(review.question)).toBeNull());
  await screen.findByText("Chưa có phản hồi phù hợp");
  expect(fetcher).toHaveBeenCalledTimes(4);
});

it.each([403, 404])("keeps rows and totals hidden when closing during a retry after HTTP %i", async status => {
  const fetcher = open();
  const button = await screen.findByText("Xem chi tiết");
  const denied = () => new Response(JSON.stringify(failure(status === 403 ? "ACCESS_DENIED" : "RESOURCE_NOT_FOUND")), { status });
  fetcher.mockResolvedValueOnce(denied());
  fireEvent.click(button);
  await screen.findByRole("alert");

  let finishDetail!: (value: Response) => void;
  let finishList!: (value: Response) => void;
  fetcher.mockReturnValueOnce(new Promise(resolve => { finishDetail = resolve; }))
    .mockReturnValueOnce(new Promise(resolve => { finishList = resolve; }));
  fireEvent.click(screen.getByText("Thử lại"));
  await screen.findByText("Đang kiểm tra quyền xem…");
  expect(screen.queryByText(review.question)).toBeNull();
  expect(screen.queryByText("Tổng phản hồi")).toBeNull();

  fireEvent.click(screen.getByLabelText("Đóng hộp thoại"));
  await screen.findByText("Đang tải phản hồi…");
  await act(async () => finishDetail(new Response(JSON.stringify(shared(review)))));
  expect(screen.queryByText(review.question)).toBeNull();
  expect(screen.queryByText(review.answer)).toBeNull();
  expect(screen.queryByText("Tổng phản hồi")).toBeNull();
  expect(fetcher).toHaveBeenCalledTimes(4);
  expect(fetcher.mock.calls[3][0].href).toBe(fetcher.mock.calls[0][0].href);
  finishList(status === 403 ? denied() : new Response(JSON.stringify(shared(emptyReviews))));
  if (status === 403) expect(await screen.findByRole("alert")).toHaveTextContent("không có quyền");
  else await screen.findByText("Chưa có phản hồi phù hợp");
  expect(screen.queryByText(review.question)).toBeNull();
});

it("refreshes the list even if the detail retry succeeds", async () => {
  const fetcher = open();
  const button = await screen.findByText("Xem chi tiết");
  fetcher.mockResolvedValueOnce(new Response(JSON.stringify(failure("ACCESS_DENIED")), { status: 403 }))
    .mockResolvedValueOnce(new Response(JSON.stringify(shared(review))))
    .mockResolvedValueOnce(new Response(JSON.stringify(shared(emptyReviews))));
  fireEvent.click(button);
  fireEvent.click(await screen.findByText("Thử lại"));
  await screen.findByText(review.answer);
  expect(screen.queryByText("Tổng phản hồi")).toBeNull();
  fireEvent.click(screen.getByLabelText("Đóng hộp thoại"));
  await screen.findByText("Chưa có phản hồi phù hợp");
  expect(fetcher).toHaveBeenCalledTimes(4);
});
