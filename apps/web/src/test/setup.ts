import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
  configurable: true,
  value: () => undefined,
});

if (typeof HTMLDialogElement !== "undefined") {
  HTMLDialogElement.prototype.showModal ??= function showModal() { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close ??= function close() { this.removeAttribute("open"); };
}

afterEach(() => {
  cleanup();
  // The selected organisation is kept per browser tab; each test starts with a fresh one.
  window.sessionStorage.clear();
});
