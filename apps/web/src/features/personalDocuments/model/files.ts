import { maxBytes, mediaTypes, type PersonalDocument } from "../api/personalDocument";

export function fileProblem(files: ArrayLike<File>) {
  if (files.length !== 1) return "Hãy chọn đúng một tệp PDF hoặc DOCX.";
  const file = files[0];
  if (!file.name.trim() || file.name.length > 512 || /[\x00-\x1f\x7f-\x9f]/.test(file.name)) return "Tên tệp không hợp lệ hoặc dài quá 512 ký tự.";
  if (file.size < 5) return "Tệp quá nhỏ hoặc chưa có nội dung.";
  if (file.size > maxBytes) return "Tệp vượt quá 20 MiB. Hãy chọn tệp nhỏ hơn.";
  const name = file.name.toLowerCase();
  if (!file.type) return "Không xác định được loại tệp. Hãy chọn lại tệp PDF hoặc DOCX.";
  if (!(name.endsWith(".pdf") && file.type === mediaTypes.PDF) && !(name.endsWith(".docx") && file.type === mediaTypes.DOCX)) {
    return "Cần tệp PDF hoặc DOCX có phần mở rộng khớp với loại tệp.";
  }
}

export function downloadName(doc: PersonalDocument) {
  const extension = "." + doc.format.toLowerCase();
  const base = doc.fileName.split(/[\\/]/).pop()!.replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069:*?"<>|]/g, "").trim();
  const stem = base.toLowerCase().endsWith(extension) ? base.slice(0, -extension.length) : base;
  return (Array.from(stem.replace(/^\.+|[. ]+$/g, "")).slice(0, 100).join("") || "tai-lieu") + extension;
}

export function originalAvailable(doc: PersonalDocument) {
  return doc.status !== "UPLOADING" && doc.status !== "FAILED_UPLOAD";
}
