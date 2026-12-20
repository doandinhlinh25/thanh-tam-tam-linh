import { describe, expect, it } from "vitest";
import { courseId, secondTenantId, tenantId } from "../../../test/workspaceFixtures";
import { deleted, deleting, pdf, personalPage, workerOff } from "../../../test/personalFixtures";
import { downloadName, fileProblem, originalAvailable } from "../model/files";
import { decodeDeletion, decodeDocument, decodePage, decodeProcessing, maxBytes, mediaTypes } from "./personalDocument";

const filters = { page: 1, q: "", status: "" } as const;
describe("personal metadata", () => {
  it("preserves null counts and checks the selected UUID and tenant", () => {
    expect(decodeDocument(pdf, tenantId)).toMatchObject({ courseId: null, pageCount: null, chunkCount: null });
    expect(() => decodeDocument(pdf, tenantId, pdf.id.slice(0, -1) + "2")).toThrow();
    for (const bad of [
      { id: "../other" }, { tenantId: secondTenantId }, { accessScope: "COURSE" }, { format: "HTML" },
      { contentType: "text/html" }, { uiStatus: "completed" }, { byteSize: maxBytes + 1 }, { fileName: "\u0000.pdf" },
    ]) expect(() => decodeDocument({ ...pdf, ...bad }, tenantId)).toThrow();
  });
  it("checks pagination, duplicates and filters before displaying rows", () => {
    expect(decodePage(personalPage(), tenantId, filters).items).toHaveLength(1);
    expect(() => decodePage(personalPage([pdf, pdf]), tenantId, filters)).toThrow();
    expect(() => decodePage({ ...personalPage(), totalPages: 2 }, tenantId, filters)).toThrow();
    expect(() => decodePage(personalPage(), tenantId, { ...filters, courseId })).toThrow();
    expect(() => decodePage(personalPage(), tenantId, { ...filters, status: "failed" })).toThrow();
  });
  it("rejects invented percentages and inconsistent cleanup acknowledgements", () => {
    expect(decodeProcessing(workerOff, tenantId, pdf.id).document.status).toBe("UPLOADED");
    expect(() => decodeProcessing({ ...workerOff, progress: 70 }, tenantId, pdf.id)).toThrow();
    expect(decodeDeletion(deleting, pdf.id, 202)).toEqual({ pending: true, blocked: false, nextRetryAt: null });
    expect(() => decodeDeletion(deleting, pdf.id, 200)).toThrow();
    expect(() => decodeDeletion({ ...deleted, cleanupPending: true }, pdf.id)).toThrow();
    expect(() => decodeDeletion({ ...deleted, cleanup: { ...deleted.cleanup, status: "BLOCKED" } }, pdf.id)).toThrow();
    expect(() => decodeDeletion({ ...deleting, cleanup: deleted.cleanup }, pdf.id)).toThrow();
    expect(decodeDeletion(deleted, pdf.id, 200).pending).toBe(false);
  });
});

describe("original files", () => {
  const file = (name: string = pdf.fileName, type: string = mediaTypes.PDF, contents = "%PDF-") => new File([contents], name, { type });
  it("checks file count, length, extension, size and declared MIME before upload", () => {
    const large = file();
    Object.defineProperty(large, "size", { value: maxBytes + 1 });
    for (const invalid of [[], [file(), file()], [large], [file("")], [file("x\t.pdf")], [file("x".repeat(509) + ".pdf")],
      [file("x.pdf", "")], [file("x.pdf", "text/plain")], [file("x.docx")], [file("x.png")], [file("x.pdf", mediaTypes.PDF, "1234")]]) {
      expect(fileProblem(invalid)).toBeTruthy();
    }
    expect(fileProblem([file()])).toBeUndefined();
    expect(fileProblem([file("bài.DOCX", mediaTypes.DOCX)])).toBeUndefined();
  });
  it("uses a safe download name and allows processing failures to retain their original", () => {
    expect(downloadName({ ...pdf, fileName: "../path/\u202ebài?.PDF" })).toBe("bài.pdf");
    expect(downloadName({ ...pdf, fileName: "..\\.pdf" })).toBe("tai-lieu.pdf");
    expect(originalAvailable({ ...pdf, status: "FAILED_UPLOAD" })).toBe(false);
    expect(originalAvailable({ ...pdf, status: "FAILED" })).toBe(true);
  });
});
