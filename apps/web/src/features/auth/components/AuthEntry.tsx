import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Icon, type IconName } from "../../../shared/ui/Icon";

const points: { icon: IconName; title: string; text: string }[] = [
  { icon: "sparkles", title: "Hỏi đáp theo môn học", text: "Câu trả lời dựa trên tài liệu của môn và kèm nguồn trích dẫn." },
  { icon: "file", title: "Tài liệu ở một nơi", text: "Xem và tải tài liệu môn học trên máy tính hoặc điện thoại." },
  { icon: "clock", title: "Xem lại bất cứ lúc nào", text: "Các cuộc trò chuyện được lưu để bạn ôn tập." },
];

/** The shared frame of the sign-in and sign-up screens; the side panel is hidden on small screens. */
export function AuthEntry({ label, children }: { label: string; children: ReactNode }) {
  return <main className="real-auth-page auth-entry"><div className="auth-entry-frame">
    <aside className="auth-entry-side" aria-label="Giới thiệu EduAssist">
      <p className="auth-entry-title">Học cùng tài liệu của chính lớp bạn</p>
      <ul>{points.map(point => <li key={point.title}>
        <span className="auth-entry-icon"><Icon name={point.icon} size={18} /></span>
        <span><strong>{point.title}</strong>{point.text}</span>
      </li>)}</ul>
    </aside>
    <section className="real-auth-card" aria-label={label}>
      <Link className="real-auth-brand auth-entry-brand" to="/login">
        <span className="auth-entry-mark" aria-hidden="true"><Icon name="sparkles" size={20} /></span>
        <span>EduAssist <small>Trợ lý học tập AI</small></span>
      </Link>
      {children}
    </section>
  </div></main>;
}
