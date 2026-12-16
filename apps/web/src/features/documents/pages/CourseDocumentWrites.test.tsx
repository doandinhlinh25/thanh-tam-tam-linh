import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import App from "../../../app/App";
import { renderApp } from "../../../test/renderApp";
import { account } from "../../../test/authFixtures";
import {
  courseId,
  coursePage,
  dashboard,
  document as queuedDoc,
  failedRetryable,
  failedRetryableProcessing,
  failure,
  pageOf,
  processing,
  reprocessAttempt,
  shared,
  tenant,
  tenantId,
  tenantPage,
  uploadedCourseDocument,
} from "../../../test/workspaceFixtures";

const json = (body: unknown, status = 200, headers: HeadersInit = {}) =>
  new Response(JSON.stringify(body), { status, headers });

let role: "tenant_admin" | "student";
let docState: typeof queuedDoc;
let processingState: typeof processing | typeof failedRetryableProcessing;
let uploadHandler: (init: RequestInit) => Response;
let reprocessHandler: (init: RequestInit) => Response;
let authReads: number;
let uploadCalls: RequestInit[];
let reprocessCalls: RequestInit[];
let processingReads: number;
let documentReads: number;

beforeEach(() => {
  vi.stubEnv("VITE_REAL_AUTH_ENABLED", "true");
  vi.stubEnv("VITE_DOCUMENT_READS_ENABLED", "true");
  vi.stubEnv("VITE_COURSE_DOCUMENT_WRITES_ENABLED", "true");
  role = "tenant_admin";
  docState = failedRetryable;
  processingState = failedRetryableProcessing;
  authReads = 0;
  uploadCalls = [];
  reprocessCalls = [];
  processingReads = 0;
  documentReads = 0;
  uploadHandler = () => json(shared(uploadedCourseDocument), 202);
  reprocessHandler = () => {
    docState = queuedDoc;
    processingState = { ...processing, document: queuedDoc };
    return json(shared(reprocessAttempt), 202);
  };
  vi.stubGlobal("fetch", vi.fn(async (input: URL | string, init: RequestInit = {}) => {
    const url = new URL(String(input), "http://localhost");
    const path = url.pathname;
    const method = init.method ?? "GET";
    if (path.endsWith("/auth/me")) { authReads++; return json({ code: "success", account }); }
    if (path.endsWith("/auth/csrf")) return json({ code: "success", csrfToken: "test-csrf" });
    if (path === "/api/v1/tenants") return json(shared(tenantPage([{ ...tenant, role }])));
    if (path.endsWith("/courses")) return json(shared(coursePage()));
    if (path.endsWith("/dashboard")) return json({ code: "success", data: dashboard });
    if (method === "POST" && path === `/api/v1/courses/${courseId}/documents`) {
      uploadCalls.push(init);
      return uploadHandler(init);
    }
    if (method === "POST" && path === `/api/v1/courses/${courseId}/documents/${failedRetryable.id}/reprocess`) {
      reprocessCalls.push(init);
      return reprocessHandler(init);
    }
    if (path.endsWith("/processing")) {
      processingReads++;
      return json(shared(processingState));
    }
    if (path.includes(`/courses/${courseId}/documents/`)) {
      return json(shared(docState));
    }
    if (path === `/api/v1/tenants/${tenantId}/documents`) {
      documentReads++;
      return json(shared(pageOf([docState])));
    }
    throw new Error(`Unexpected test request: ${method} ${path}`);
  }));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function openDocuments() {
  renderApp(<App />, "/workspace/documents");
  fireEvent.change(await screen.findByLabelText("Tổ chức", { selector: "select" }), { target: { value: tenantId } });
  await screen.findByText(docState.fileName);
}

it("keeps workspace strictly read-only when VITE_COURSE_DOCUMENT_WRITES_ENABLED is false", async () => {
  vi.stubEnv("VITE_COURSE_DOCUMENT_WRITES_ENABLED", "false");
  await openDocuments();
  expect(screen.queryByRole("button", { name: /Tải tài liệu lên/i })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`Xem ${failedRetryable.fileName}`) }));
  await screen.findByText("Tiến trình xử lý");
  expect(screen.queryByRole("button", { name: "Xử lý lại" })).not.toBeInTheDocument();
});

it("hides course upload and reprocess controls for student role", async () => {
  role = "student";
  await openDocuments();
  expect(screen.queryByRole("button", { name: /Tải tài liệu lên/i })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`Xem ${failedRetryable.fileName}`) }));
  await screen.findByText("Tiến trình xử lý");
  expect(screen.queryByRole("button", { name: "Xử lý lại" })).not.toBeInTheDocument();
});

it("blocks upload submission client-side when no course is selected", async () => {
  await openDocuments();
  fireEvent.click(screen.getByRole("button", { name: "Tải tài liệu lên" }));
  fireEvent.change(screen.getByLabelText("Môn học đích"), { target: { value: "" } });
  fireEvent.click(screen.getByRole("button", { name: "Tải lên PDF" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Vui lòng chọn môn học");
  expect(uploadCalls).toHaveLength(0);
});

it("validates PDF client-side, uploads with CSRF/Idempotency-Key without X-Tenant-Id, and renders 202 QUEUED banner", async () => {
  await openDocuments();
  fireEvent.click(screen.getByRole("button", { name: "Tải tài liệu lên" }));

  const fileInput = screen.getByLabelText("Tệp PDF");
  fireEvent.change(fileInput, { target: { files: [new File(["plain text"], "bad.pdf", { type: "application/pdf" })] } });
  fireEvent.click(screen.getByRole("button", { name: "Tải lên PDF" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("%PDF-");
  expect(uploadCalls).toHaveLength(0);

  const validPdf = new File(["%PDF-1.7\nlecture"], "Bài giảng 02.pdf", { type: "application/pdf" });
  fireEvent.change(fileInput, { target: { files: [validPdf] } });
  const readsBefore = documentReads;
  fireEvent.click(screen.getByRole("button", { name: "Tải lên PDF" }));

  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("QUEUED"));
  const status = screen.getByRole("status");
  expect(status).toHaveTextContent("Bài giảng 02.pdf");
  expect(status).toHaveTextContent("QUEUED");
  expect(uploadCalls).toHaveLength(1);
  const headers = uploadCalls[0].headers as Record<string, string>;
  expect(headers["X-CSRF-Token"]).toBe("test-csrf");
  expect(headers["Idempotency-Key"]).toMatch(/^upload:/);
  expect(headers["X-Tenant-Id"]).toBeUndefined();
  await waitFor(() => expect(documentReads).toBeGreaterThan(readsBefore));
});

it("handles Kong 403 Origin, 503 retry reusing Idempotency-Key, rotating key on new file, and Kong 401 revalidation", async () => {
  await openDocuments();
  fireEvent.click(screen.getByRole("button", { name: "Tải tài liệu lên" }));
  const fileInput = screen.getByLabelText("Tệp PDF");
  fireEvent.change(fileInput, { target: { files: [new File(["%PDF-1.7\na"], "a.pdf", { type: "application/pdf" })] } });

  uploadHandler = () => json({ message: "Origin is not allowed." }, 403);
  fireEvent.click(screen.getByRole("button", { name: "Tải lên PDF" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Origin");

  uploadHandler = () => json(failure("DOCUMENT_QUEUE_UNAVAILABLE"), 503);
  fireEvent.click(screen.getByRole("button", { name: "Thử gửi lại" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Phiên đăng nhập của bạn được giữ lại");
  const key1 = (uploadCalls[0].headers as Record<string, string>)["Idempotency-Key"];
  const key2 = (uploadCalls[1].headers as Record<string, string>)["Idempotency-Key"];
  expect(key2).toBe(key1);

  fireEvent.change(fileInput, { target: { files: [new File(["%PDF-1.7\nb"], "b.pdf", { type: "application/pdf" })] } });
  uploadHandler = () => json({ message: "Invalid session." }, 401);
  const authBefore = authReads;
  fireEvent.click(screen.getByRole("button", { name: "Tải lên PDF" }));
  await waitFor(() => expect(authReads).toBeGreaterThan(authBefore));
  const key3 = (uploadCalls[2].headers as Record<string, string>)["Idempotency-Key"];
  expect(key3).not.toBe(key2);
});

it("reprocesses eligible failed documents with empty JSON body and immediately refreshes status", async () => {
  await openDocuments();
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`Xem ${failedRetryable.fileName}`) }));
  const reprocessBtn = await screen.findByRole("button", { name: "Xử lý lại" });
  const readsBefore = processingReads;
  fireEvent.click(reprocessBtn);

  expect(await screen.findByRole("status")).toHaveTextContent("Đã xếp lịch xử lý lại tài liệu");
  expect(reprocessCalls).toHaveLength(1);
  expect(reprocessCalls[0].body).toBe("{}");
  expect(reprocessCalls[0].headers).toMatchObject({
    "X-Tenant-Id": tenantId,
    "X-CSRF-Token": "test-csrf",
    "Content-Type": "application/json",
  });
  await waitFor(() => expect(processingReads).toBeGreaterThan(readsBefore));
});

it("shows disabled reason when reprocess is FEATURE_DISABLED or REPROCESS_NOT_ALLOWED", async () => {
  processingState = { ...failedRetryableProcessing, reprocess: { enabled: false, stateEligible: false, reasonCode: "FEATURE_DISABLED" } };
  await openDocuments();
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`Xem ${failedRetryable.fileName}`) }));
  expect(await screen.findByText(/chưa được bật trên máy chủ/i)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Xử lý lại" })).not.toBeInTheDocument();
});

it("shows non-retryable explanation when reprocess stateEligible is false (REPROCESS_NOT_ALLOWED)", async () => {
  processingState = { ...failedRetryableProcessing, reprocess: { enabled: true, stateEligible: false, reasonCode: "REPROCESS_NOT_ALLOWED" } };
  await openDocuments();
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`Xem ${failedRetryable.fileName}`) }));
  expect(await screen.findByText(/không thể xử lý lại; hãy tải lên bản PDF mới/i)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Xử lý lại" })).not.toBeInTheDocument();
});

it("handles reprocess 429 RETRY_RATE_LIMITED with countdown", async () => {
  reprocessHandler = () => json(failure("RETRY_RATE_LIMITED"), 429, { "Retry-After": "60" });
  await openDocuments();
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`Xem ${failedRetryable.fileName}`) }));
  fireEvent.click(await screen.findByRole("button", { name: "Xử lý lại" }));
  expect(await screen.findByText(/vượt giới hạn số lần xử lý lại/i)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /Thử lại xử lý/i })).toBeDisabled();
});

it("handles reprocess 409 DOCUMENT_SOURCE_MISSING and auto-refreshes processing state", async () => {
  reprocessHandler = () => json(failure("DOCUMENT_SOURCE_MISSING"), 409);
  await openDocuments();
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`Xem ${failedRetryable.fileName}`) }));
  const reprocessBtn = await screen.findByRole("button", { name: "Xử lý lại" });
  const readsBefore = processingReads;
  fireEvent.click(reprocessBtn);
  expect(await screen.findByText(/Tệp PDF gốc không còn tồn tại/i)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Thử lại xử lý/i })).not.toBeInTheDocument();
  await waitFor(() => expect(processingReads).toBeGreaterThan(readsBefore));
});
