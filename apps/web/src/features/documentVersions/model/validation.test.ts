import { describe, expect, it } from "vitest";
import {
  createVersionIdempotencyKey,
  describeVersionError,
  IDEMPOTENCY_KEY_RE,
  MAX_VERSION_PDF_BYTES,
  validatePdfMetadata,
  validateVersionPdf,
} from "./validation";
import { ApiError } from "../../../shared/api/apiError";
import { WorkspaceError } from "../../workspace/api/workspaceRequest";
import { makePdfFile } from "../../../test/documentVersionsFixtures";

describe("documentVersions validation", () => {
  it("accepts a valid PDF with %PDF- magic header within 10 MiB", async () => {
    const file = makePdfFile("lecture-01.pdf");
    expect(validatePdfMetadata(file)).toBeNull();
    expect(await validateVersionPdf(file)).toBeNull();
  });

  it("rejects empty, oversized, wrong-MIME, wrong-extension, and bad-magic files", async () => {
    expect(validatePdfMetadata(null)).toMatch(/chọn một tệp PDF/i);

    const empty = new File([], "empty.pdf", { type: "application/pdf" });
    expect(validatePdfMetadata(empty)).toMatch(/rỗng/i);

    const wrongMime = new File(["%PDF-1.7"], "notes.pdf", { type: "text/plain" });
    expect(validatePdfMetadata(wrongMime)).toMatch(/application\/pdf/i);

    const wrongExt = new File(["%PDF-1.7"], "notes.docx", { type: "application/pdf" });
    expect(validatePdfMetadata(wrongExt)).toMatch(/\.pdf/i);

    const fakePdf = new File(["NOT_A_PDF_HEADER"], "fake.pdf", { type: "application/pdf" });
    expect(validatePdfMetadata(fakePdf)).toBeNull();
    expect(await validateVersionPdf(fakePdf)).toMatch(/%PDF-/);

    const exactLimit = new File([new Uint8Array(MAX_VERSION_PDF_BYTES)], "exact.pdf", {
      type: "application/pdf",
    });
    expect(validatePdfMetadata(exactLimit)).toBeNull();

    const overLimit = new File([new Uint8Array(MAX_VERSION_PDF_BYTES + 1)], "huge.pdf", {
      type: "application/pdf",
    });
    expect(validatePdfMetadata(overLimit)).toMatch(/10 MiB/);
  });

  it("generates contract-compliant Idempotency-Key values", () => {
    const k1 = createVersionIdempotencyKey("replace");
    const k2 = createVersionIdempotencyKey("restore");
    expect(k1).toMatch(IDEMPOTENCY_KEY_RE);
    expect(k2).toMatch(IDEMPOTENCY_KEY_RE);
    expect(k1).not.toBe(k2);
  });

  it("maps contract error codes to safe UI actions", () => {
    expect(describeVersionError(new WorkspaceError("api", 401, "SESSION_INVALID")).revalidateSession).toBe(true);
    expect(describeVersionError(new WorkspaceError("api", 403, "CSRF_INVALID")).revalidateSession).toBe(true);
    expect(describeVersionError(new WorkspaceError("api", 403, "FEATURE_DISABLED")).featureDisabled).toBe(true);
    expect(describeVersionError(new WorkspaceError("api", 409, "VERSION_CONFLICT")).refreshVersions).toBe(true);
    expect(describeVersionError(new WorkspaceError("api", 409, "VERSION_BUSY")).refreshVersions).toBe(true);
    expect(describeVersionError(new WorkspaceError("api", 409, "VERSION_OPERATION_ABORTED")).rotateIdempotencyKey).toBe(true);
    expect(describeVersionError(new WorkspaceError("api", 409, "IDEMPOTENCY_CONFLICT")).rotateIdempotencyKey).toBe(true);
    const unavailable = describeVersionError(new WorkspaceError("api", 503, "DOCUMENT_STORAGE_UNAVAILABLE"));
    expect(unavailable.revalidateSession).toBe(false);
    expect(unavailable.message).toMatch(/gián đoạn/i);

    // Base ApiError thrown directly by AuthSession.withCsrf and sendHttp must also be classified accurately.
    const csrfSessionErr = describeVersionError(new ApiError("Cần xác minh lại phiên.", "api", 401, "SESSION_INVALID"));
    expect(csrfSessionErr.revalidateSession).toBe(true);
    expect(describeVersionError(new ApiError("Mạng lỗi", "network")).message).toMatch(/Không thể kết nối/i);
    expect(describeVersionError(new ApiError("Đã hủy", "aborted")).message).toMatch(/đã bị hủy/i);
  });
});
