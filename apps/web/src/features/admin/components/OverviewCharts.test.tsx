import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DailyBarChart, fillDays, SegmentBar } from "./OverviewCharts";

describe("overview charts", () => {
  it("fills every UTC day in [from, to) with zero where the report has no group", () => {
    const points = fillDays("2026-12-21", "2026-12-24", new Map([["2026-12-22", 4]]));
    expect(points).toEqual([{ day: "2026-12-21", count: 0 }, { day: "2026-12-22", count: 4 }, { day: "2026-12-23", count: 0 }]);
  });

  it("draws one bar per non-zero day, totals them and lists every day in a table", () => {
    const { container } = render(<DailyBarChart points={fillDays("2026-12-21", "2026-12-24", new Map([["2026-12-22", 4], ["2026-12-23", 3]]))} unit="lượt hỏi" caption="Theo ngày" />);
    expect(container.querySelectorAll(".overview-chart-bar")).toHaveLength(2);
    expect(screen.getByRole("img", { name: "Theo ngày: tổng 7 lượt hỏi" })).toBeInTheDocument();
    const rows = within(screen.getByRole("table")).getAllByRole("row");
    expect(rows.map(r => r.textContent)).toEqual(["Ngày (UTC)Số lượt hỏi", "21/12/20260", "22/12/20264", "23/12/20263"]);
    fireEvent.mouseEnter(container.querySelectorAll(".overview-chart-hit")[1]);
    expect(screen.getByRole("status")).toHaveTextContent("4 lượt hỏi22/12/2026");
  });

  it("labels every share with its count and percent", () => {
    render(<SegmentBar label="Trạng thái" segments={[
      { key: "a", label: "Hoàn tất", value: 3, tone: "good" },
      { key: "b", label: "Thất bại", value: 1, tone: "critical" },
      { key: "c", label: "Đang xử lý", value: 0, tone: "warning" },
    ]} />);
    expect(screen.getByRole("img", { name: "Trạng thái: Hoàn tất 3, Thất bại 1, Đang xử lý 0" })).toBeInTheDocument();
    expect(screen.getAllByRole("listitem").map(li => li.textContent)).toEqual(["Hoàn tất375%", "Thất bại125%", "Đang xử lý00%"]);
  });
});
