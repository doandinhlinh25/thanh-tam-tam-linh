import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Icon } from "../../../shared/ui/Icon";
import { Button, Modal } from "../../../shared/ui/Primitives";
import { courseDocumentWritesEnabled, personalEnabled, personalPath, workspaceEnabled } from "../../workspace/config/workspaceConfig";
import { pathWithTenant } from "../../workspace/model/tenantScope";

export type DocumentsTab = "course" | "mine";
export const courseDocumentsPath = "/workspace/documents";
/** Query flag a tab reads to open its upload form after the shared chooser. */
export const UPLOAD_PARAM = "upload";

const tabs: { id: DocumentsTab; path: string; label: string; hint: string; enabled: () => boolean }[] = [
  { id: "course", path: courseDocumentsPath, label: "Môn học", hint: "Cả lớp xem, AI dùng để trả lời", enabled: workspaceEnabled },
  { id: "mine", path: personalPath, label: "Của tôi", hint: "Riêng tư, AI không dùng", enabled: personalEnabled },
];

/** Shared heading for course and personal documents: one "Tài liệu" page with two tabs and one upload entry. */
export function DocumentsHeader({ active, tenantId, canUploadCourse, actions, onUploadHere, headingRef }: {
  active: DocumentsTab;
  tenantId: string;
  canUploadCourse: boolean;
  actions?: React.ReactNode;
  /** Opens this tab's own upload form when the chooser picks the current tab. */
  onUploadHere: () => void;
  headingRef?: React.Ref<HTMLHeadingElement>;
}) {
  const navigate = useNavigate();
  const [choosing, setChoosing] = useState(false);
  const courseUpload = canUploadCourse && courseDocumentWritesEnabled();
  const mineUpload = personalEnabled();
  const visibleTabs = tabs.filter(tab => tab.enabled());

  const choose = (target: DocumentsTab) => {
    setChoosing(false);
    if (target === active) onUploadHere();
    else navigate(pathWithTenant(`${tabs.find(tab => tab.id === target)!.path}?${UPLOAD_PARAM}=1`, tenantId));
  };
  const startUpload = () => {
    if (courseUpload && mineUpload) setChoosing(true);
    else choose(courseUpload ? "course" : "mine");
  };

  return <header className="docs-header">
    <div className="docs-header-top">
      <div>
        <h1 ref={headingRef} tabIndex={-1}>Tài liệu</h1>
        <p className="page-description">{active === "course" ? "Tài liệu của các môn học bạn được xem. Hỏi đáp AI trả lời dựa trên các tài liệu này." : "Tệp riêng của bạn trong tổ chức này. Chỉ bạn xem được, AI không dùng các tệp này."}</p>
      </div>
      <div className="docs-header-actions">
        {(courseUpload || mineUpload) && <Button variant="primary" icon="upload" onClick={startUpload}>Tải tài liệu lên</Button>}
        {actions}
      </div>
    </div>
    {visibleTabs.length > 1 && <nav className="docs-tabs" aria-label="Loại tài liệu">
      {visibleTabs.map(tab => (
        <Link key={tab.id} to={pathWithTenant(tab.path, tenantId)} aria-current={tab.id === active ? "page" : undefined} className="docs-tab">
          <Icon name={tab.id === "course" ? "file" : "course"} size={16} />
          <span><strong>{tab.label}</strong><small>{tab.hint}</small></span>
        </Link>
      ))}
    </nav>}
    <Modal open={choosing} title="Tải tài liệu lên" description="Ai được xem tệp này?" onClose={() => setChoosing(false)}>
      <div className="upload-choices">
        <button type="button" className="upload-choice" onClick={() => choose("course")}>
          <span className="upload-choice-icon"><Icon name="file" size={20} /></span>
          <span className="upload-choice-text">
            <strong>Cả lớp của một môn học</strong>
            <span>Giảng viên và sinh viên của môn xem được. Hỏi đáp AI dùng tệp này để trả lời.</span>
            <small>Chỉ PDF, tối đa 10 MB · bắt buộc chọn môn</small>
          </span>
        </button>
        <button type="button" className="upload-choice" onClick={() => choose("mine")}>
          <span className="upload-choice-icon is-private"><Icon name="course" size={20} /></span>
          <span className="upload-choice-text">
            <strong>Chỉ mình tôi</strong>
            <span>Không ai khác xem được, kể cả quản trị viên. AI không dùng tệp này.</span>
            <small>PDF hoặc DOCX, tối đa 20 MiB · nhãn môn tùy chọn</small>
          </span>
        </button>
      </div>
    </Modal>
  </header>;
}
