import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { workspaceApi } from "../../workspace/api/workspaceApi";
import type { DocumentMetadata, DocumentPage } from "../../workspace/api/workspaceApi.types";
import { courseId, document, tenantId } from "../../../test/workspaceFixtures";
import { CourseSources } from "./CourseSources";

const doc = (id: string, fileName: string, uiStatus: DocumentMetadata["uiStatus"]): DocumentMetadata => ({ ...document, id, fileName, uiStatus });
const page = (items: DocumentMetadata[]): DocumentPage => ({ items, total: items.length, totalPages: 1, page: 1, pageSize: 100, hasNextPage: false, hasPreviousPage: false });

function show(items: DocumentMetadata[], onSuggest = vi.fn()) {
  const documents = vi.spyOn(workspaceApi, "documents").mockResolvedValue(page(items));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <CourseSources userId="u1" tenantId={tenantId} courseId={courseId} showSuggestions onSuggest={onSuggest} />
    </QueryClientProvider>,
  );
  return { documents, onSuggest };
}

afterEach(() => vi.restoreAllMocks());

describe("CourseSources", () => {
  it("lists ready documents for the selected course and suggests a question", async () => {
    const { documents, onSuggest } = show([doc("d1", "Chuong-1.pdf", "completed"), doc("d2", "Chuong-2.pdf", "processing")]);
    expect(await screen.findByText(/Dựa trên 1 tài liệu đã sẵn sàng/)).toBeInTheDocument();
    expect(screen.getByText(/1 đang xử lý/)).toBeInTheDocument();
    expect(documents).toHaveBeenCalledWith(expect.objectContaining({ tenantId, courseId }), expect.anything(), expect.anything());
    await userEvent.click(screen.getByRole("button", { name: /Chuong-1/ }));
    expect(onSuggest).toHaveBeenCalledWith('Tài liệu "Chuong-1" trình bày những nội dung chính nào?');
  });

  it("warns before asking when no document is ready", async () => {
    show([doc("d2", "Chuong-2.pdf", "pending")]);
    expect(await screen.findByRole("status")).toHaveTextContent("1 tài liệu đang xử lý");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("says when the course has no documents at all", async () => {
    show([]);
    expect(await screen.findByRole("status")).toHaveTextContent("chưa có tài liệu nào xử lý xong");
  });
});
