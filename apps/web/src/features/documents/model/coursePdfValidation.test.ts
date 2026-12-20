import { describe, expect, it } from "vitest";
import { ApiError } from "../../../shared/api/apiError";
import { WorkspaceError } from "../../workspace/api/workspaceApi";
import { createIdempotencyKey, describeCourseWriteError, MAX_COURSE_PDF_BYTES, validateCoursePdf } from "./coursePdfValidation";

describe("coursePdfValidation", () => {
  it("accepts valid PDF with %PDF- signature and normalizes empty browser MIME on .pdf", async () => {
    const pdf = new File(["%PDF-1.7\nbody"], "lecture.pdf", { type: "application/pdf" });
    const res = await validateCoursePdf(pdf);
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.file).toBe(pdf);

    const emptyMime = new File(["%PDF-1.4\nbody"], "linux.pdf", { type: "" });
    const normalized = await validateCoursePdf(emptyMime);
    expect(normalized.ok).toBe(true);
    if (normalized.ok) expect(normalized.file.type).toBe("application/pdf");
  });

  it("rejects missing, empty, oversized, long-name, wrong-MIME, and bad-signature files", async () => {
    expect((await validateCoursePdf(null)).ok).toBe(false);
    expect((await validateCoursePdf(new File([], "empty.pdf", { type: "application/pdf" }))).ok).toBe(false);
    expect((await validateCoursePdf(new File(["%PDF-1.4"], "a".repeat(509) + ".pdf", { type: "application/pdf" }))).ok).toBe(false);
    expect((await validateCoursePdf(new File(["%PDF-1.4"], "notes.docx", { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }))).ok).toBe(false);
    expect((await validateCoursePdf(new File(["NOT-A-PDF"], "fake.pdf", { type: "application/pdf" }))).ok).toBe(false);

    const oversized = new File([new Uint8Array(MAX_COURSE_PDF_BYTES + 1)], "huge.pdf", { type: "application/pdf" });
    const oversizedResult = await validateCoursePdf(oversized);
    expect(oversizedResult.ok).toBe(false);
    if (!oversizedResult.ok) expect(oversizedResult.message).toContain("10 MB");
  });

  it("generates contract-compliant Idempotency-Key values", () => {
    const key = createIdempotencyKey("reprocess");
    expect(key).toMatch(/^[A-Za-z0-9._:-]{1,128}$/);
  });

  it("maps Kong policy, Document Service, rate-limit, and network errors accurately", () => {
    expect(describeCourseWriteError(new WorkspaceError("api", 401, "SESSION_INVALID"), "upload").expired).toBe(true);
    expect(describeCourseWriteError(new WorkspaceError("api", 403, "ORIGIN_NOT_ALLOWED"), "upload").message).toContain("Origin");
    expect(describeCourseWriteError(new WorkspaceError("api", 403, "CSRF_REQUIRED"), "upload").message).toContain("CSRF");
    expect(describeCourseWriteError(new WorkspaceError("api", 413, "DOCUMENT_FILE_TOO_LARGE"), "upload")).toMatchObject({ rotateKey: true });
    expect(describeCourseWriteError(new WorkspaceError("api", 409, "DOCUMENT_SOURCE_MISSING"), "reprocess")).toMatchObject({ rotateKey: true, refreshState: true });
    const retryAt = Date.now() + 60_000;
    expect(describeCourseWriteError(new WorkspaceError("api", 429, "RETRY_RATE_LIMITED", retryAt), "reprocess")).toMatchObject({ retryAt, expired: false });
    expect(describeCourseWriteError(new WorkspaceError("api", 503, "DOCUMENT_QUEUE_UNAVAILABLE"), "upload")).toMatchObject({ expired: false, rotateKey: false });
    expect(describeCourseWriteError(new ApiError("net", "network"), "upload")).toMatchObject({ expired: false, rotateKey: false });
  });
});
