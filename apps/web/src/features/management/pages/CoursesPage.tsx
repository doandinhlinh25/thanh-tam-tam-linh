import { useEffect, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button, EmptyState, LoadingSkeleton, Modal, Pagination, SelectField } from "../../../shared/ui/Primitives";
import { ReadError } from "../../workspace/components/ReadError";
import { readOptions } from "../../workspace/model/readQueries";
import { managementApi as defaultApi, type CourseDetail, type CourseStatus, type ManagementApi, type TenantRole } from "../api/managementApi";
import { ConfirmDialog, Feedback, type TenantProps } from "../components/common";
import { activeMembers, COURSE_STATUS_LABELS, personNames } from "../model/labels";
import { changedFields, clearDrafts, useDraft } from "../model/drafts";
import { manageKey, useAction } from "../model/useAction";
import "../management.css";

const isManager = (role: TenantRole) => role === "tenant_owner" || role === "tenant_admin";

export default function CoursesPage({ userId, userName, tenant, api = defaultApi }: TenantProps & { api?: ManagementApi }) {
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useDraft(`${userId}:${tenant.id}:opened-course`, "");
  const draftKey = `${userId}:${tenant.id}:course`;
  const [creating, setCreating] = useDraft(`${draftKey}:open`, false);
  const closeCreate = () => { setCreating(false); clearDrafts(draftKey); };
  const closeCourse = () => { setSelected(""); clearDrafts(`${userId}:${tenant.id}:edit-course:`); };
  const [deleted, setDeleted] = useState(false);
  const manager = isManager(tenant.role);
  const action = useAction(userId);
  const courses = useQuery({ ...readOptions, queryKey: manageKey(userId, tenant.id, "courses", page),
    queryFn: ({ signal }) => api.courses(tenant.id, page, signal) });
  // Deleting the last course of the last page must not leave an empty page behind.
  const lastPage = courses.data ? Math.max(1, courses.data.totalPages) : undefined;
  useEffect(() => { if (lastPage && page > lastPage) setPage(lastPage); }, [page, lastPage]);

  return <div className="page-stack manage-page">
    <header className="manage-header">
      <div><h1 tabIndex={-1}>Môn học</h1>
        <p className="page-description">{manager ? "Tạo môn, phân công giảng viên và ghi danh sinh viên." : "Các môn bạn được phân công và sinh viên của từng môn."}</p></div>
      {manager && <div className="manage-header-actions"><Button variant="primary" icon="plus" onClick={() => { action.clear(); setDeleted(false); clearDrafts(draftKey); setCreating(true); }}>Tạo môn học</Button></div>}
    </header>
    {!creating && <Feedback error={action.error} notice={deleted ? "Đã xóa môn học." : action.notice} />}
    <section className="manage-cards" aria-label="Danh sách môn học">
      {courses.isError ? <ReadError error={courses.error} onRetry={() => void courses.refetch()} />
        : courses.isPending ? <LoadingSkeleton label="Đang tải môn học…" lines={3} />
        : courses.data.items.length === 0 ? <EmptyState title="Chưa có môn học" description={manager ? "Bấm “Tạo môn học” để bắt đầu." : "Bạn chưa được phân công môn nào."} />
        : courses.data.items.map(course => <article key={course.id} className="panel manage-card">
          <div><strong>{course.code}</strong><span className={`manage-tag is-${course.status}`}>{COURSE_STATUS_LABELS[course.status]}</span></div>
          <h2>{course.name}</h2>
          {course.description && <p>{course.description}</p>}
          <Button aria-label={`Mở môn ${course.code}`} onClick={() => { action.clear(); setDeleted(false); setSelected(course.id); }}>{manager ? "Quản lý" : "Xem sinh viên"}</Button>
        </article>)}
    </section>
    {courses.data && courses.data.totalPages > 1 && <Pagination page={page} pageSize={20} total={courses.data.total} onPageChange={setPage} />}
    <Modal open={creating} title="Tạo môn học" onClose={closeCreate}>
      {creating && <CreateCourseForm draftKey={`${draftKey}:input`} busy={action.busy} error={action.error} onSubmit={async input => {
        if (await action.run(csrf => api.createCourse(tenant.id, input, csrf), `Đã tạo môn ${input.code}.`)) closeCreate();
      }} />}
    </Modal>
    <Modal open={Boolean(selected)} title="Chi tiết môn học" size="large" onClose={closeCourse}>
      {selected && <CoursePanel key={selected} courseId={selected} userId={userId} userName={userName} tenant={tenant} api={api} onDeleted={() => { closeCourse(); setDeleted(true); }} />}
    </Modal>
  </div>;
}

function CreateCourseForm({ draftKey, busy, error, onSubmit }: { draftKey: string; busy: boolean; error: string; onSubmit: (input: { code: string; name: string; description: string }) => void }) {
  const [input, setInput] = useDraft(draftKey, { code: "", name: "", description: "" });
  const [problem, setProblem] = useState("");
  const send = (event: FormEvent) => {
    event.preventDefault();
    const value = { code: input.code.trim(), name: input.name.trim(), description: input.description.trim() };
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(value.code)) return setProblem("Mã môn chỉ gồm chữ không dấu, số, gạch nối hoặc gạch dưới.");
    if (!value.name) return setProblem("Hãy nhập tên môn học.");
    setProblem("");
    onSubmit(value);
  };
  return <form className="manage-form" onSubmit={send} noValidate>
    <label htmlFor="course-code">Mã môn</label>
    <input id="course-code" className="manage-input" maxLength={40} placeholder="Ví dụ: CS101" value={input.code} onChange={e => setInput({ ...input, code: e.target.value })} />
    <label htmlFor="course-name">Tên môn</label>
    <input id="course-name" className="manage-input" maxLength={150} value={input.name} onChange={e => setInput({ ...input, name: e.target.value })} />
    <label htmlFor="course-description">Mô tả <span>(không bắt buộc)</span></label>
    <textarea id="course-description" className="manage-input" rows={3} maxLength={2000} value={input.description} onChange={e => setInput({ ...input, description: e.target.value })} />
    {(problem || error) && <p role="alert" className="live-notice manage-error">{problem || error}</p>}
    <div className="manage-actions"><Button type="submit" variant="primary" disabled={busy}>Tạo môn</Button></div>
  </form>;
}

function CoursePanel({ courseId, userId, userName, tenant, api, onDeleted }: TenantProps & { courseId: string; api: ManagementApi; onDeleted: () => void }) {
  const manager = isManager(tenant.role);
  const action = useAction(userId);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const detail = useQuery({ ...readOptions, queryKey: manageKey(userId, tenant.id, "course", courseId), queryFn: ({ signal }) => api.course(tenant.id, courseId, signal) });
  const students = useQuery({ ...readOptions, queryKey: manageKey(userId, tenant.id, "students", courseId), queryFn: ({ signal }) => api.students(tenant.id, courseId, signal) });
  // Member and invitation lists are manager-only; lecturers see account ids.
  const members = useQuery({ ...readOptions, enabled: manager, queryKey: manageKey(userId, tenant.id, "members", "all"),
    queryFn: ({ signal }) => api.allMembers(tenant.id, signal) });
  const invitations = useQuery({ ...readOptions, enabled: manager, queryKey: manageKey(userId, tenant.id, "invitations"),
    queryFn: ({ signal }) => api.allInvitations(tenant.id, signal) });
  const name = personNames([...(members.data ?? []), ...(students.data ?? []), ...(detail.data?.lecturers ?? [])], invitations.data ?? [], { id: userId, name: userName });

  if (detail.isError) return <ReadError error={detail.error} onRetry={() => void detail.refetch()} />;
  if (!detail.data) return <LoadingSkeleton label="Đang tải môn học…" lines={3} />;
  const course = detail.data;
  const current = activeMembers(members.data ?? []).filter(m => m.status === "active");
  const lecturerIds = course.lecturers.map(l => l.userId);
  const studentIds = (students.data ?? []).map(s => s.userId);
  const lecturerChoices = current.filter(m => m.role !== "student" && !lecturerIds.includes(m.userId)).map(m => m.userId);
  const studentChoices = current.filter(m => m.role === "student" && !studentIds.includes(m.userId)).map(m => m.userId);

  return <div className="manage-course">
    <Feedback error={action.error} notice={action.notice} />
    {manager ? <CourseEditForm draftKey={`${userId}:${tenant.id}:edit-course:${courseId}`} course={course} busy={action.busy}
      onSubmit={input => void action.run(csrf => api.editCourse(tenant.id, courseId, input, csrf), "Đã lưu môn học.")} />
      : <div><h3>{course.code} · {course.name}</h3>{course.description && <p>{course.description}</p>}</div>}

    <PeopleSection title="Giảng viên" empty="Chưa phân công giảng viên." ids={lecturerIds} name={name} busy={action.busy}
      removeLabel="Gỡ" onRemove={manager ? id => void action.run(csrf => api.removeLecturer(tenant.id, courseId, id, csrf), "Đã gỡ giảng viên.") : undefined}
      choices={manager ? lecturerChoices : undefined} addLabel="Phân công"
      onAdd={id => void action.run(csrf => api.assignLecturer(tenant.id, courseId, id, csrf), "Đã phân công giảng viên.")} />

    {students.isError ? <ReadError error={students.error} onRetry={() => void students.refetch()} />
      : <PeopleSection title={`Sinh viên (${students.data?.length ?? course.studentCount})`} empty={students.isPending ? "Đang tải danh sách…" : "Chưa có sinh viên nào."}
        ids={studentIds} name={name} busy={action.busy}
        removeLabel="Bỏ ghi danh" onRemove={manager ? id => void action.run(csrf => api.unenroll(tenant.id, courseId, id, csrf), "Đã bỏ ghi danh.") : undefined}
        choices={manager ? studentChoices : undefined} addLabel="Ghi danh"
        onAdd={id => void action.run(csrf => api.enroll(tenant.id, courseId, id, csrf), "Đã ghi danh sinh viên.")} />}

    {manager && <section><h3>Xóa môn học</h3>
      <Button variant="danger" icon="trash" disabled={action.busy} onClick={() => setConfirmDelete(true)}>Xóa môn học</Button></section>}
    <ConfirmDialog open={confirmDelete} title={`Xóa môn ${course.code}`} confirmLabel="Xác nhận xóa" busy={action.busy}
      message={`Giảng viên và sinh viên sẽ không còn thấy môn “${course.name}” và tài liệu của môn.`}
      onClose={() => setConfirmDelete(false)}
      onConfirm={() => void action.run(csrf => api.deleteCourse(tenant.id, courseId, csrf), "Đã xóa môn học.").then(ok => { setConfirmDelete(false); if (ok) onDeleted(); })} />
  </div>;
}

function CourseEditForm({ draftKey, course, busy, onSubmit }: { draftKey: string; course: CourseDetail; busy: boolean; onSubmit: (input: { name?: string; description?: string; status?: CourseStatus }) => void }) {
  // Only the fields being changed are stored; the rest follow the course, including others' changes.
  type Fields = { name: string; description: string; status: CourseStatus };
  const [edited, setEdited] = useDraft<Partial<Fields>>(draftKey, {});
  const stored: Fields = { name: course.name, description: course.description, status: course.status };
  const input: Fields = { ...stored, ...edited };
  const saved = Object.keys(edited).length > 0 && Object.keys(changedFields(stored, edited)).length === 0;
  useEffect(() => { if (saved) clearDrafts(draftKey); }, [saved, draftKey]);
  const setInput = (next: Fields) => setEdited(current => changedFields(stored, { ...current, ...changedFields(input, next) }));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!input.name.trim()) return;
    const trimmed: Partial<Fields> = { ...edited,
      ...(edited.name !== undefined ? { name: edited.name.trim() } : {}),
      ...(edited.description !== undefined ? { description: edited.description.trim() } : {}) };
    setEdited(trimmed);
    const patch = changedFields(stored, trimmed);
    if (Object.keys(patch).length) onSubmit(patch);
  };
  return <form className="manage-form" aria-label="Thông tin môn học" onSubmit={submit}>
    <h3>{course.code}</h3>
    <label htmlFor="edit-course-name">Tên môn</label>
    <input id="edit-course-name" className="manage-input" maxLength={150} required value={input.name} onChange={e => setInput({ ...input, name: e.target.value })} />
    <label htmlFor="edit-course-description">Mô tả</label>
    <textarea id="edit-course-description" className="manage-input" rows={2} maxLength={2000} value={input.description} onChange={e => setInput({ ...input, description: e.target.value })} />
    <label htmlFor="edit-course-status">Trạng thái</label>
    <SelectField id="edit-course-status" value={input.status} onChange={e => setInput({ ...input, status: e.target.value as CourseStatus })}>
      {Object.entries(COURSE_STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </SelectField>
    <div className="manage-actions"><Button type="submit" variant="primary" disabled={busy || !input.name.trim()}>Lưu thay đổi</Button></div>
  </form>;
}

function PeopleSection({ title, empty, ids, name, busy, removeLabel, onRemove, choices, addLabel, onAdd }: {
  title: string; empty: string; ids: string[]; name: ReturnType<typeof personNames>; busy: boolean;
  removeLabel: string; onRemove?: (id: string) => void; choices?: string[]; addLabel: string; onAdd: (id: string) => void;
}) {
  const [picked, setPicked] = useState("");
  const value = choices?.includes(picked) ? picked : "";
  return <section aria-label={title}>
    <h3>{title}</h3>
    {ids.length === 0 ? <p className="muted-copy">{empty}</p> : <ul className="manage-people">{ids.map(id => <li key={id}>
      <span className="manage-person"><span>{name(id)}</span>{name.email(id) && <small>{name.email(id)}</small>}</span>
      {onRemove && <Button variant="ghost" aria-label={`${removeLabel} ${name(id)}`} disabled={busy} onClick={() => onRemove(id)}>{removeLabel}</Button>}
    </li>)}</ul>}
    {choices && <div className="manage-add">
      <SelectField aria-label={`Chọn người để ${addLabel.toLowerCase()}`} value={value} disabled={choices.length === 0} onChange={e => setPicked(e.target.value)}>
        <option value="">{choices.length ? "Chọn thành viên" : "Không còn ai phù hợp"}</option>
        {choices.map(id => <option key={id} value={id}>{name.email(id) ? `${name(id)} · ${name.email(id)}` : name(id)}</option>)}
      </SelectField>
      <Button disabled={busy || !value} onClick={() => { onAdd(value); setPicked(""); }}>{addLabel}</Button>
    </div>}
  </section>;
}
