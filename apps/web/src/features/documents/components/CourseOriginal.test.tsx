import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { courseId, tenantId } from "../../../test/workspaceFixtures";
import { stubInlinePdf } from "../../../test/inlinePdf";
import { createCourseContentApi } from "../api/courseContentApi";
import { CourseOriginal, pdfName } from "./CourseOriginal";

vi.mock("../../auth/model/AuthSessionProvider", () => ({ useAuthSession: () => ({ session: { revalidate: vi.fn() } }) }));

const pdf = "%PDF-1.7 test";
const response = (body: BodyInit, status = 200, type = "application/pdf") => new Response(body, { status, headers: { "Content-Type": type } });
const scope = { userId: "u", tenantId, courseId };
const show = (fetcher: typeof fetch) => render(<CourseOriginal scope={scope} reference={{ id: "doc-1", courseId }} fileName="Chương 1.pdf" byteSize={pdf.length} api={createCourseContentApi({ fetcher })} />);

afterEach(() => vi.restoreAllMocks());

describe("CourseOriginal", () => {
  it("fetches with the tenant header and shows the PDF from a blob URL", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response(pdf));
    URL.createObjectURL = vi.fn(() => "blob:course-pdf"); URL.revokeObjectURL = vi.fn();
    stubInlinePdf(true);
    const { unmount } = show(fetcher);
    await userEvent.click(screen.getByRole("button", { name: "Xem PDF" }));
    expect(await screen.findByLabelText("Xem trước PDF")).toHaveAttribute("data", "blob:course-pdf");
    expect(String(fetcher.mock.calls[0][0])).toContain(`/api/v1/courses/${courseId}/documents/doc-1/content`);
    expect(new Headers(fetcher.mock.calls[0][1]!.headers).get("X-Tenant-Id")).toBe(tenantId);
    unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:course-pdf");
  });

  it.each([
    [404, "DOCUMENT_SOURCE_MISSING", /không còn tệp gốc/],
    [403, "ACCESS_DENIED", /không còn quyền/],
    [409, "VERSION_CONFLICT", /vừa thay đổi/],
  ])("explains a %s %s refusal", async (status, errorCode, message) => {
    const body = JSON.stringify({ successful: false, data: null, error: { errorCode, errorMessage: "x", fieldErrors: {} } });
    show(vi.fn<typeof fetch>().mockResolvedValue(response(body, status, "application/json")));
    await userEvent.click(screen.getByRole("button", { name: "Tải về" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
  });

  it("refuses bytes that are not the listed PDF", async () => {
    show(vi.fn<typeof fetch>().mockResolvedValue(response("<html>login</html>")));
    await userEvent.click(screen.getByRole("button", { name: "Xem PDF" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/vừa thay đổi/);
    expect(screen.queryByLabelText("Xem trước PDF")).not.toBeInTheDocument();
  });

  it("makes a safe download name", () => {
    expect(pdfName("../a/Chương: 1?.PDF")).toBe("Chương 1.pdf");
    expect(pdfName("..")).toBe("tai-lieu.pdf");
  });
});
