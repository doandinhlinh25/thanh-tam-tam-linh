import { render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { stubInlinePdf } from "../../test/inlinePdf";
import { hasInlineViewer, PdfPreview } from "./PdfPreview";

vi.mock("./PdfPages", () => ({ default: () => <p>trang tự vẽ</p> }));
afterEach(() => stubInlinePdf(false));

it("draws the pages itself on phones, including iPhones that report a viewer", async () => {
  stubInlinePdf(false);
  Object.defineProperty(navigator, "pdfViewerEnabled", { configurable: true, value: true });
  expect(hasInlineViewer()).toBe(false);
  render(<PdfPreview file={new Blob(["%PDF"])} />);
  expect(await screen.findByText("trang tự vẽ")).toBeInTheDocument();
});

it("keeps the browser viewer on desktops", () => {
  stubInlinePdf(true);
  URL.createObjectURL = vi.fn(() => "blob:a"); URL.revokeObjectURL = vi.fn();
  render(<PdfPreview file={new Blob(["%PDF"])} />);
  expect(screen.getByLabelText("Xem trước PDF")).toHaveAttribute("data", "blob:a");
});
