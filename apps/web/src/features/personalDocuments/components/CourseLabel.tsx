import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button, Pagination, SelectField } from "../../../shared/ui/Primitives";
import { ReadError } from "../../workspace/components/ReadError";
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

export function CourseLabel({ scope, value, onChange, filter }: Props) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(1);
  const courses = useQuery({ ...readOptions, enabled: open,
    queryKey: ["personal", scope.userId, scope.tenantId, "labels", page],
    queryFn: ({ signal }) => workspaceApi.courses(scope.tenantId, page, signal),
  });
  const label = filter ? "Lọc theo nhãn môn" : "Gắn nhãn môn";
  const none = filter ? "Tất cả nhãn môn" : "Không gắn nhãn";
  const pagination = courses.data?.pagination;
  return <div className="personal-label">
    <Button type="button" aria-expanded={open} icon="course" onClick={() => setOpen(!open)}>
      {label}{value && " · " + value.name}
    </Button>
    {value && <Button type="button" variant="ghost" onClick={() => onChange()}>{filter ? "Bỏ lọc nhãn" : "Bỏ nhãn"}</Button>}
    {open && <div className="personal-choices">
      {!filter && <small>Gắn nhãn chỉ giúp bạn tìm lại tệp. Lớp học không xem được tệp này.</small>}
      {courses.isError ? <ReadError error={courses.error} onRetry={() => void courses.refetch()} />
        : courses.isPending ? <p role="status">Đang tải nhãn môn…</p>
        : courses.data.courses.length === 0 ? <p role="status">Chưa có môn học để gắn nhãn.</p>
        : <SelectField aria-label={label} value={value?.id ?? ""} onChange={event => {
          onChange(courses.data.courses.find(c => c.id === event.target.value)); setOpen(false);
        }}>
          <option value="">{none}</option>
          {value && !courses.data.courses.some(c => c.id === value.id) && <option value={value.id}>{value.name}</option>}
          {courses.data.courses.map(course => <option value={course.id} key={course.id}>{course.code} · {course.name}</option>)}
        </SelectField>}
      {pagination && pagination.totalPages > 1 && <Pagination page={page} total={pagination.total} pageSize={pagination.limit} onPageChange={setPage} />}
    </div>}
  </div>;
}
