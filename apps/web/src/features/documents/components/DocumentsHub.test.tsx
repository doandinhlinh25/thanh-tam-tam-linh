import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DocumentsHeader } from "./DocumentsHub";

function Where() { const l = useLocation(); return <output aria-label="where">{l.pathname + l.search}</output>; }

function renderHeader(props: Partial<Parameters<typeof DocumentsHeader>[0]> = {}) {
  const onUploadHere = vi.fn();
  render(<MemoryRouter initialEntries={["/workspace/documents"]}>
    <Routes><Route path="*" element={<><DocumentsHeader active="course" tenantId="507f1f77bcf86cd799439011" canUploadCourse onUploadHere={onUploadHere} {...props} /><Where /></>} /></Routes>
  </MemoryRouter>);
  return { onUploadHere };
}

describe("DocumentsHeader", () => {
  beforeEach(() => {
    vi.stubEnv("VITE_REAL_AUTH_ENABLED", "true");
    vi.stubEnv("VITE_PERSONAL_DOCUMENTS_ENABLED", "true");
    vi.stubEnv("VITE_DOCUMENT_READS_ENABLED", "true");
    vi.stubEnv("VITE_COURSE_DOCUMENT_WRITES_ENABLED", "true");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("shows both tabs and marks the current one", () => {
    renderHeader();
    expect(screen.getByRole("link", { name: /^Môn học/ })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: /^Của tôi/ })).not.toHaveAttribute("aria-current");
  });

  it("asks who may see the file and opens this tab's form for a course upload", async () => {
    const { onUploadHere } = renderHeader();
    await userEvent.click(screen.getByRole("button", { name: "Tải tài liệu lên" }));
    expect(screen.getByText("Ai được xem tệp này?")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Cả lớp của một môn học/ }));
    expect(onUploadHere).toHaveBeenCalledTimes(1);
  });

  it("sends a private upload to the Của tôi tab with its form open", async () => {
    renderHeader();
    await userEvent.click(screen.getByRole("button", { name: "Tải tài liệu lên" }));
    await userEvent.click(screen.getByRole("button", { name: /Chỉ mình tôi/ }));
    expect(screen.getByLabelText("where")).toHaveTextContent("/workspace/personal-documents?upload=1&tenantId=507f1f77bcf86cd799439011");
  });

  it("skips the question for a student, who can only upload privately", async () => {
    renderHeader({ canUploadCourse: false });
    await userEvent.click(screen.getByRole("button", { name: "Tải tài liệu lên" }));
    expect(screen.getByLabelText("where")).toHaveTextContent("/workspace/personal-documents?upload=1");
  });
});
