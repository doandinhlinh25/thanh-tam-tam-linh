import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createRef } from "react";
import { StudentAssistant } from "../features/student/pages/StudentWorkspace";
import { demoAccounts } from "../features/demo/adapters/demoData";
import { initialCourses } from "../features/demo/adapters/mockData";
import App from "./App";
import { renderApp } from "../test/renderApp";

describe("role-based demo routes", () => {
  it("opens the explicit demo login route for a visitor", () => {
    renderApp(<App />);
    expect(screen.getByRole("heading", { name: "Đăng nhập" })).toBeInTheDocument();
  });

  it("does not offer admin as a public signup role", async () => {
    const { user } = renderApp(<App />);
    await user.click(screen.getByRole("button", { name: "Đăng ký" }));
    expect(screen.getByRole("heading", { name: "Tạo tài khoản demo" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /Sinh viên/ })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /Giáo viên/ })).toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: /Quản trị viên/ })).not.toBeInTheDocument();
  });

  it("rejects an invalid demo login with an announced error", async () => {
    const { user } = renderApp(<App />);
    await user.type(screen.getByLabelText("Email"), "wrong@example.test");
    await user.type(screen.getByLabelText("Mật khẩu"), "wrong-password");
    const form = screen.getByLabelText("Email").closest("form");
    expect(form).not.toBeNull();
    await user.click(form!.querySelector<HTMLButtonElement>('button[type="submit"]')!);
    expect(await screen.findByRole("alert")).toHaveTextContent(/Email hoặc mật khẩu demo chưa đúng/);
  });

  it("redirects a protected student URL to login without a demo session", () => {
    renderApp(<App />, "/student/courses");
    expect(screen.getByRole("heading", { name: "Đăng nhập" })).toBeInTheDocument();
  });

  it("enters the student home through the demo quick-entry", async () => {
    const { user } = renderApp(<App />);
    await user.click(screen.getByRole("button", { name: /Sinh viên/ }));
    expect(await screen.findByText(/hôm nay bạn muốn học gì/)).toBeInTheDocument();
  });

  it("opens the student courses page from URL navigation", async () => {
    const { user } = renderApp(<App />);
    await user.click(screen.getByRole("button", { name: /Sinh viên/ }));
    await user.click(within(await screen.findByRole("navigation", { name: "Điều hướng chính" })).getByRole("button", { name: "Môn học của tôi" }));
    expect(await screen.findByRole("heading", { name: "Môn học của tôi" })).toBeInTheDocument();
  });

  it("opens the student's personal document destination", async () => {
    const { user } = renderApp(<App />);
    await user.click(screen.getByRole("button", { name: /Sinh viên/ }));
    await user.click(within(await screen.findByRole("navigation", { name: "Điều hướng chính" })).getByRole("button", { name: "Tài liệu cá nhân" }));
    expect(await screen.findByRole("heading", { name: "Thêm tài liệu của bạn" })).toBeInTheDocument();
  });

  it("rejects unsupported files in the student personal library", async () => {
    const { user } = renderApp(<App />);
    await user.click(screen.getByRole("button", { name: /Sinh viên/ }));
    await user.click(within(await screen.findByRole("navigation", { name: "Điều hướng chính" })).getByRole("button", { name: "Tài liệu cá nhân" }));
    const input = screen.getByLabelText("Chọn tệp PDF hoặc DOCX");
    await user.upload(input, new File(["text"], "notes.txt", { type: "application/pdf" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Chọn tệp có định dạng PDF hoặc DOCX.");
    expect(screen.getByText("Thư viện cá nhân đang trống")).toBeInTheDocument();
    await user.upload(input, new File(["valid pdf"], "retry.pdf", { type: "application/pdf" }));
    expect(screen.getByText("retry.pdf")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows mock transfer progress and can cancel without adding the file", async () => {
    const { user } = renderApp(<App />);
    await user.click(screen.getByRole("button", { name: /Sinh viên/ }));
    await user.click(within(await screen.findByRole("navigation", { name: "Điều hướng chính" })).getByRole("button", { name: "Tài liệu cá nhân" }));
    await user.upload(screen.getByLabelText("Chọn tệp PDF hoặc DOCX"), new File(["pdf"], "notes.pdf", { type: "application/pdf" }));
    await user.click(screen.getByRole("button", { name: "Thêm vào tài liệu cá nhân" }));
    expect(await screen.findByRole("progressbar", { name: "Tiến trình mô phỏng" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Hủy" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Đã hủy thao tác mô phỏng");
    expect(screen.getByText("Thư viện cá nhân đang trống")).toBeInTheDocument();
  });

  it("adds selected student file metadata after the demo progress completes", async () => {
    const { user } = renderApp(<App />);
    await user.click(screen.getByRole("button", { name: /Sinh viên/ }));
    await user.click(within(await screen.findByRole("navigation", { name: "Điều hướng chính" })).getByRole("button", { name: "Tài liệu cá nhân" }));
    await user.upload(screen.getByLabelText("Chọn tệp PDF hoặc DOCX"), new File(["pdf content"], "lecture.pdf", { type: "application/pdf" }));
    await user.click(screen.getByRole("button", { name: "Thêm vào tài liệu cá nhân" }));
    const input = screen.getByLabelText("Chọn tệp PDF hoặc DOCX");
    expect(input).toBeDisabled();
    expect(screen.getByRole("button", { name: "Đổi tệp" })).toBeDisabled();
    const processingButton = screen.getByRole("button", { name: "Đang xử lý demo…" });
    expect(processingButton).toBeDisabled();
    await user.click(processingButton);
    expect(screen.getByRole("progressbar", { name: "Tiến trình mô phỏng" })).toBeInTheDocument();
    expect(await screen.findByText("lecture.pdf", {}, { timeout: 2500 })).toBeInTheDocument();
    expect(screen.getByText(/Mô phỏng demo · Chỉ lưu tên, định dạng và dung lượng/)).toBeInTheDocument();
    expect(screen.getAllByText("lecture.pdf")).toHaveLength(1);
  });

  it("keeps the original file when a change event reaches the locked input during progress", async () => {
    const { user } = renderApp(<App />);
    await user.click(screen.getByRole("button", { name: /Sinh viên/ }));
    await user.click(within(await screen.findByRole("navigation", { name: "Điều hướng chính" })).getByRole("button", { name: "Tài liệu cá nhân" }));
    const input = screen.getByLabelText("Chọn tệp PDF hoặc DOCX");
    await user.upload(input, new File(["original"], "original.pdf", { type: "application/pdf" }));
    await user.click(screen.getByRole("button", { name: "Thêm vào tài liệu cá nhân" }));

    const replacementInput = document.createElement("input");
    replacementInput.type = "file";
    document.body.append(replacementInput);
    await user.upload(replacementInput, new File(["replacement"], "replacement.pdf", { type: "application/pdf" }));
    expect(replacementInput.files?.item(0)?.name).toBe("replacement.pdf");
    await user.upload(input, new File(["replacement"], "replacement.pdf", { type: "application/pdf" }));
    // Programmatic dispatch bypasses the browser's disabled-control behavior to exercise the handler guard.
    fireEvent.change(input, { target: { files: replacementInput.files } });
    replacementInput.remove();

    expect(screen.getByText("original.pdf")).toBeInTheDocument();
    expect(screen.queryByText("replacement.pdf")).not.toBeInTheDocument();
    const addedDocument = await screen.findByRole("listitem", {}, { timeout: 2500 });
    expect(within(addedDocument).getByText("original.pdf")).toBeInTheDocument();
    expect(screen.queryByText("replacement.pdf")).not.toBeInTheDocument();
    expect(screen.getAllByText("original.pdf")).toHaveLength(1);
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
  });

  it("ignores a dropped replacement while personal document progress is active", async () => {
    const { user } = renderApp(<App />);
    await user.click(screen.getByRole("button", { name: /Sinh viên/ }));
    await user.click(within(await screen.findByRole("navigation", { name: "Điều hướng chính" })).getByRole("button", { name: "Tài liệu cá nhân" }));
    await user.upload(screen.getByLabelText("Chọn tệp PDF hoặc DOCX"), new File(["first"], "first.pdf", { type: "application/pdf" }));
    await user.click(screen.getByRole("button", { name: "Thêm vào tài liệu cá nhân" }));

    const dropTarget = screen.getByText("first.pdf").closest(".drop-zone");
    expect(dropTarget).not.toBeNull();
    const input = screen.getByLabelText("Chọn tệp PDF hoặc DOCX");
    expect(input).toBeDisabled();
    const replacementInput = document.createElement("input");
    replacementInput.type = "file";
    document.body.append(replacementInput);
    await user.upload(replacementInput, new File(["second"], "second.pdf", { type: "application/pdf" }));
    fireEvent.drop(dropTarget!, { dataTransfer: { files: replacementInput.files } as unknown as DataTransfer });
    replacementInput.remove();
    expect(screen.getByText("first.pdf")).toBeInTheDocument();
    expect(screen.queryByText("second.pdf")).not.toBeInTheDocument();

    const addedDocument = await screen.findByRole("listitem", {}, { timeout: 2500 });
    expect(within(addedDocument).getByText("first.pdf")).toBeInTheDocument();
    expect(screen.queryByText("second.pdf")).not.toBeInTheDocument();
    expect(screen.getByText(/Chỉ là metadata demo; chưa được tải lên, đọc hoặc đưa vào AI/)).toBeInTheDocument();
  });

  it("keeps the teacher course list within assigned demo courses", async () => {
    const { user } = renderApp(<App />);
    await user.click(screen.getByRole("button", { name: /Giáo viên/ }));
    await user.click(await screen.findByRole("button", { name: "Môn được phân công" }));
    expect(await screen.findByText("SE210")).toBeInTheDocument();
    expect(screen.queryByText("CS101")).not.toBeInTheDocument();
  });

  it("shows the admin evaluation demo route and its synthetic disclosure", async () => {
    const { user } = renderApp(<App />);
    await user.click(screen.getByRole("button", { name: /Quản trị viên/ }));
    await user.click(await screen.findByRole("button", { name: "Đánh giá AI" }));
    expect(await screen.findByRole("heading", { name: "Đánh giá AI" })).toBeInTheDocument();
    expect(screen.getByText(/Không gọi mô hình AI hoặc dịch vụ đánh giá thật/)).toBeInTheDocument();
  });

  it("uses the same fixed sample score when an admin runs evaluation", async () => {
    const { user } = renderApp(<App />);
    await user.click(screen.getByRole("button", { name: /Quản trị viên/ }));
    await user.click(await screen.findByRole("button", { name: "Đánh giá AI" }));
    const sampleRow = screen.getByRole("row", { name: /Mạng nơ-ron cập nhật trọng số/ });
    await user.click(screen.getByRole("button", { name: "Chạy đánh giá" }));
    expect(await within(sampleRow).findByText("94%", {}, { timeout: 2500 })).toBeInTheDocument();
  });

  it("leaves an unmatched admin evaluation question without an invented score", async () => {
    const { user } = renderApp(<App />);
    await user.click(screen.getByRole("button", { name: /Quản trị viên/ }));
    await user.click(await screen.findByRole("button", { name: "Đánh giá AI" }));
    await user.click(screen.getByRole("button", { name: "Thêm câu hỏi" }));
    await user.type(screen.getByPlaceholderText("Nhập câu hỏi cần đánh giá"), "Câu hỏi kiểm thử chưa có fixture");
    await user.type(screen.getByPlaceholderText("Nhập đáp án mong đợi"), "Đáp án tham chiếu mẫu");
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Thêm câu hỏi" }));
    const newRow = screen.getByRole("row", { name: /Câu hỏi kiểm thử chưa có fixture/ });
    expect(within(newRow).getByText("Chưa chạy")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Chạy đánh giá" }));
    expect(await within(newRow).findByText("Chưa chạy", {}, { timeout: 2500 })).toBeInTheDocument();
  });

  it("shows a not-found page for an unknown URL", () => {
    renderApp(<App />, "/missing-route");
    expect(screen.getByRole("heading", { name: "Trang này chưa có trong bản demo." })).toBeInTheDocument();
  });

  it("keeps the assistant's unsupported question separate from technical error", async () => {
    const { user } = renderApp(<App />);
    await user.click(screen.getByRole("button", { name: /Sinh viên/ }));
    await user.click(await screen.findByRole("button", { name: "Trợ lý AI" }));
    await user.click(screen.getByRole("button", { name: "Câu hỏi chưa có nguồn" }));
    expect(await screen.findByText(/chưa tìm thấy đủ thông tin/)).toBeInTheDocument();
    expect(screen.queryByText(/Không thể hoàn tất câu hỏi/)).not.toBeInTheDocument();
  });

  it("shows a sample citation for a matching assistant question", async () => {
    const { user } = renderApp(<App />);
    await user.click(screen.getByRole("button", { name: /Sinh viên/ }));
    await user.click(within(await screen.findByRole("navigation", { name: "Điều hướng chính" })).getByRole("button", { name: "Trợ lý AI" }));
    await user.click(screen.getByRole("button", { name: /Mạng nơ-ron cập nhật trọng số/ }));
    await waitFor(() => expect(screen.getAllByText("Nguồn tham khảo mẫu")).toHaveLength(2));
    expect(within(screen.getByRole("log")).getAllByRole("button", { name: /Neural Networks/ })).toHaveLength(2);
    expect(within(screen.getByRole("log")).getAllByRole("button", { name: /Machine Learning/ })).toHaveLength(2);
  });

  it("contains citation keyboard focus and restores its opener on close, cancel and backdrop", async () => {
    const { user } = renderApp(<App />);
    await user.click(screen.getByRole("button", { name: /Sinh viên/ }));
    await user.click(within(await screen.findByRole("navigation", { name: "Điều hướng chính" })).getByRole("button", { name: "Trợ lý AI" }));
    const opener = screen.getByRole("button", { name: /Bài giảng tuần 06/ });
    await user.click(opener);
    const dialog = screen.getByRole("dialog", { name: /Bài giảng tuần 06/ });
    const close = within(dialog).getByRole("button", { name: "Đóng chi tiết nguồn" });
    expect(close).toHaveFocus();
    await user.tab();
    expect(close).toHaveFocus();
    await user.tab({ shift: true });
    expect(close).toHaveFocus();
    expect(within(dialog).getByText(/Chưa có đường dẫn xem hoặc tải/)).toBeInTheDocument();
    expect(within(dialog).queryByRole("link")).not.toBeInTheDocument();
    await user.click(close);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
    await user.click(opener);
    // jsdom does not generate the browser's native Escape/cancel event.
    fireEvent(screen.getByRole("dialog"), new Event("cancel", { bubbles: false, cancelable: true }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
    await user.click(opener);
    fireEvent.click(screen.getByRole("dialog"));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it("records answer feedback in the current demo session", async () => {
    const { user } = renderApp(<App />);
    await user.click(screen.getByRole("button", { name: /Sinh viên/ }));
    await user.click(within(await screen.findByRole("navigation", { name: "Điều hướng chính" })).getByRole("button", { name: "Trợ lý AI" }));
    const positiveRating = screen.getByRole("button", { name: "Câu trả lời hữu ích" });
    await user.click(positiveRating);
    expect(positiveRating).toHaveAttribute("aria-pressed", "true");
    expect(await screen.findByText("Đã ghi nhận đánh giá trong phiên demo.")).toBeInTheDocument();
  });

  it("keeps the assistant's technical failure distinct from a refusal", async () => {
    const { user } = renderApp(<App />);
    await user.click(screen.getByRole("button", { name: /Sinh viên/ }));
    await user.click(within(await screen.findByRole("navigation", { name: "Điều hướng chính" })).getByRole("button", { name: "Trợ lý AI" }));
    await user.click(screen.getByRole("button", { name: "Mô phỏng lỗi kỹ thuật" }));
    expect(await screen.findByText(/Không thể hoàn tất câu hỏi/)).toBeInTheDocument();
    expect(screen.queryByText(/chưa tìm thấy đủ thông tin/)).not.toBeInTheDocument();
  });

  it("retries a technical demo response without adding another student message", async () => {
    const { user } = renderApp(<App />);
    await user.click(screen.getByRole("button", { name: /Sinh viên/ }));
    await user.click(within(await screen.findByRole("navigation", { name: "Điều hướng chính" })).getByRole("button", { name: "Trợ lý AI" }));
    await user.click(screen.getByRole("button", { name: "Mô phỏng lỗi kỹ thuật" }));
    expect(await screen.findByRole("button", { name: "Thử lại câu hỏi" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Thử lại câu hỏi" }));
    expect(await screen.findByText(/chưa tìm thấy đủ thông tin/)).toBeInTheDocument();
    expect(screen.getAllByText("Mô phỏng lỗi demo")).toHaveLength(1);
  });

  it("keeps the previous rating when a demo feedback attempt fails and retries that choice", async () => {
    const { user } = renderApp(<App />);
    await user.click(screen.getByRole("button", { name: /Sinh viên/ }));
    await user.click(within(await screen.findByRole("navigation", { name: "Điều hướng chính" })).getByRole("button", { name: "Trợ lý AI" }));
    const positive = screen.getByRole("button", { name: "Câu trả lời hữu ích" });
    const negative = screen.getByRole("button", { name: "Câu trả lời chưa hữu ích" });
    await user.click(positive);
    await user.click(screen.getByRole("checkbox", { name: "Mô phỏng lỗi đánh giá một lần" }));
    await user.click(negative);
    expect(screen.getByRole("alert")).toHaveTextContent("Lỗi đánh giá mô phỏng");
    expect(positive).toHaveAttribute("aria-pressed", "true");
    expect(negative).toHaveAttribute("aria-pressed", "false");
    await user.click(screen.getByRole("button", { name: "Thử lại đánh giá" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(positive).toHaveAttribute("aria-pressed", "false");
    expect(negative).toHaveAttribute("aria-pressed", "true");
  });

  it("renders hostile answer and citation content as inert text", async () => {
    const answer = '<img src=x onerror="alert(1)"> [mở](javascript:alert(1))';
    const documentName = '<script>alert(1)</script>.pdf';
    const snippet = '<svg onload="alert(1)"> javascript:alert(1)';
    const { user, container } = renderApp(<StudentAssistant user={demoAccounts[0]} courses={initialCourses.slice(0, 3)} course={initialCourses[2]} documents={[]} personalDocuments={[]}
      messages={[{ id: "hostile-fixture", author: "assistant", status: "answered", text: answer, createdAt: "09:00", citations: [{ id: "hostile-citation", documentId: "fixture-only", documentName, page: 1, snippet }] }]}
      draft="" pending={false} onCourseChange={vi.fn()} onDraftChange={vi.fn()} onSubmit={vi.fn()} onEnter={vi.fn()} onRate={vi.fn()} onRetry={vi.fn()} listEndRef={createRef<HTMLDivElement>()} />);
    expect(screen.getByText(answer)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /<script>/ }));
    const dialog = screen.getByRole("dialog", { name: documentName });
    expect(within(dialog).getByText(snippet)).toBeInTheDocument();
    expect(container.querySelector('img, script, svg[onload], a[href]')).toBeNull();
  });

  it("does not let a student visit the admin URL", async () => {
    const { user } = renderApp(<App />);
    await user.click(screen.getByRole("button", { name: /Sinh viên/ }));
    window.history.pushState({}, "", "/admin/evaluation");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Đánh giá AI" })).not.toBeInTheDocument());
    expect(await screen.findByText(/hôm nay bạn muốn học gì/)).toBeInTheDocument();
  });
});
