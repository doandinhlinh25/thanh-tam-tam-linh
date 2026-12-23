import { useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button, Pagination, SelectField } from "../../../shared/ui/Primitives";
import { workspaceApi } from "../../workspace/api/workspaceApi";
import type { CourseSummary } from "../../workspace/api/workspaceApi.types";
import { readOptions } from "../../workspace/model/readQueries";
import type { LibraryMemory } from "../model/library";

interface Props {
  scope: Pick<LibraryMemory, "userId" | "tenantId">;
  value?: CourseSummary;
  onChange: (course?: CourseSummary) => void;
  filter?: boolean;
}

/** Course list used both to pick a label and to show label names in the list. */
export function useLabelCourses(scope: Pick<LibraryMemory, "userId" | "tenantId">, page = 1) {
  return useQuery({ ...readOptions,
    queryKey: ["personal", scope.userId, scope.tenantId, "labels", page],
    queryFn: ({ signal }) => workspaceApi.courses(scope.tenantId, page, signal),
  });
}

/**
 * A label is one of the courses the user can already read. Picking one creates nothing
 * and shares nothing: it only lets the owner find the file again.
 */
export function CourseLabel({ scope, value, onChange, filter }: Props) {
  const [page, setPage] = useState(1);
  const courses = useLabelCourses(scope, page);
  const id = useId();
  const label = filter ? "Lọc theo nhãn môn" : "Gắn nhãn môn";
  const none = filter ? "Tất cả nhãn môn" : "Không gắn nhãn";
  const list = courses.data?.courses ?? [];
  const pagination = courses.data?.pagination;
  const status = courses.isError ? "Không tải được danh sách môn học; vẫn tải lên được khi không gắn nhãn."
    : courses.isPending ? "Đang tải môn học…"
    : list.length === 0 ? "Chưa có môn học nào để gắn nhãn." : "";

  return <div className={`personal-label${filter ? " is-filter" : ""}`}>
    {!filter && <label htmlFor={id}>Nhãn môn học <span>(không bắt buộc)</span></label>}
    <div className="personal-label-row">
      <SelectField id={id} aria-label={filter ? label : undefined} aria-describedby={filter ? undefined : `${id}-hint`}
        value={value?.id ?? ""} disabled={courses.isError || (courses.isPending && !value)}
        onChange={event => onChange(list.find(c => c.id === event.target.value))}>
        <option value="">{courses.isPending && !value ? "Đang tải môn học…" : none}</option>
        {value && !list.some(c => c.id === value.id) && <option value={value.id}>{value.name}</option>}
        {list.map(course => <option value={course.id} key={course.id}>{course.code} · {course.name}</option>)}
      </SelectField>
      {value && <Button type="button" variant="ghost" onClick={() => onChange()}>{filter ? "Bỏ lọc nhãn" : "Bỏ nhãn"}</Button>}
    </div>
    {!filter && <small id={`${id}-hint`}>Chọn một môn học có sẵn để dễ tìm lại tệp. Gắn nhãn không tạo môn mới và không chia sẻ tệp: giảng viên và lớp vẫn không xem được.</small>}
    {status && !filter && <small role="status">{status}</small>}
    {pagination && pagination.totalPages > 1 && <Pagination page={page} total={pagination.total} pageSize={pagination.limit} onPageChange={setPage} />}
  </div>;
}
