import { Button, EmptyState, Pagination, SectionCard } from "../../../shared/ui/Primitives";
import type { AiUsageGroup, AiUsageGroupBy } from "../api/aiUsageApi.types";

const formatNumber = (n: number) => n.toLocaleString("vi-VN");

interface UsageTableProps {
  groupBy: AiUsageGroupBy;
  items: AiUsageGroup[];
  page: number;
  pageSize: number;
  totalGroups: number;
  totalPages: number;
  onPageChange: (page: number) => void;
}

export function UsageTable({ groupBy, items, page, pageSize, totalGroups, totalPages, onPageChange }: UsageTableProps) {
  const showDay = groupBy === "day" || groupBy === "day-course-model";
  const showCourse = groupBy === "course" || groupBy === "day-course-model";
  const showModel = groupBy === "model" || groupBy === "day-course-model";
  const outOfRange = items.length === 0 && totalGroups > 0 && page > 1;

  return (
    <SectionCard title={`Chi tiết theo nhóm (${formatNumber(totalGroups)} nhóm)`}>
      {outOfRange ? (
        <div className="ai-usage-out-of-range" role="status">
          <p>
            Trang {formatNumber(page)} vượt quá số trang hiện có ({formatNumber(Math.max(totalPages, 1))} trang) cho tổng {formatNumber(totalGroups)} nhóm.
          </p>
          <Button variant="primary" onClick={() => onPageChange(1)}>Quay lại trang 1</Button>
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          title="Chưa có dữ liệu tiêu thụ AI"
          description="Không có bản ghi phản hồi trợ lý theo môn học nào khớp với bộ lọc UTC hiện tại. Hệ thống không tự sinh dòng 0 cho ngày trống."
        />
      ) : (
        <>
          <div className="ai-usage-table-wrap">
            <table className="ai-usage-table">
              <caption className="sr-only">Bảng thống kê tiêu thụ AI theo nhóm</caption>
              <thead>
                <tr>
                  {showDay && <th scope="col">Ngày (UTC)</th>}
                  {showCourse && <th scope="col">Môn học</th>}
                  {showModel && <th scope="col">Model</th>}
                  <th scope="col" className="num">Lượt phản hồi</th>
                  <th scope="col" className="num">Lần gọi LLM</th>
                  <th scope="col" className="num">Prompt tokens</th>
                  <th scope="col" className="num">Completion tokens</th>
                  <th scope="col" className="num">Tổng tokens</th>
                  <th scope="col" className="num">Token lỗi</th>
                  <th scope="col" className="num">Thiếu model</th>
                </tr>
              </thead>
              <tbody>
                {items.map((row, index) => (
                  <tr key={`${row.day ?? ""}|${row.courseId ?? ""}|${row.model ?? ""}|${index}`}>
                    {showDay && <td>{row.day ?? "—"}</td>}
                    {showCourse && <td>{row.courseName ?? row.courseId ?? "—"}</td>}
                    {showModel && <td>{row.model === null ? "Không rõ model" : row.model}</td>}
                    <td className="num">{formatNumber(row.requestCount)}</td>
                    <td className="num">{formatNumber(row.llmCallCount)}</td>
                    <td className="num">{formatNumber(row.promptTokens)}</td>
                    <td className="num">{formatNumber(row.completionTokens)}</td>
                    <td className="num">{formatNumber(row.totalTokens)}</td>
                    <td className="num">{formatNumber(row.invalidTokenRecordCount)}</td>
                    <td className="num">{formatNumber(row.modelUnavailableRequests)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {totalPages > 1 && (
            <Pagination page={page} pageSize={pageSize} total={totalGroups} onPageChange={onPageChange} />
          )}
        </>
      )}
    </SectionCard>
  );
}
