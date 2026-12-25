import { vi } from "vitest";

/** jsdom has no PDF viewer; pretend to be a desktop browser that has one, or a phone that has not. */
export function stubInlinePdf(available: boolean) {
  Object.defineProperty(navigator, "pdfViewerEnabled", { configurable: true, value: available });
  Object.defineProperty(window, "matchMedia", { configurable: true, value: vi.fn(() => ({ matches: available })) });
}
