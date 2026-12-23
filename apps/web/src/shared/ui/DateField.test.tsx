import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { DateField, DateTimeField, formatDay, parseTypedDay, parseTypedTime } from "./DateField";

function Harness({ initial = "", onChange = vi.fn() }: { initial?: string; onChange?: (v: string) => void }) {
  const [value, setValue] = useState(initial);
  return <><label htmlFor="d">Từ ngày</label><DateField id="d" value={value} onChange={v => { setValue(v); onChange(v); }} /></>;
}

describe("DateField", () => {
  it("formats and parses Vietnamese day order", () => {
    expect(formatDay("2026-12-03")).toBe("03/12/2026");
    expect(parseTypedDay("3/12/2026")).toBe("2026-12-03");
    expect(parseTypedDay("2026-12-03")).toBe("2026-12-03");
    expect(parseTypedDay("31/02/2026")).toBeNull();
    expect(parseTypedDay("abc")).toBeNull();
  });

  it("shows the value as dd/mm/yyyy and accepts a typed day", async () => {
    const onChange = vi.fn();
    render(<Harness initial="2026-12-03" onChange={onChange} />);
    const input = screen.getByLabelText("Từ ngày");
    expect(input).toHaveValue("03/12/2026");
    await userEvent.clear(input);
    await userEvent.type(input, "15/11/2026{Enter}");
    expect(onChange).toHaveBeenLastCalledWith("2026-11-15");
  });

  it("restores the last valid day when the typed text is not a date", async () => {
    const onChange = vi.fn();
    render(<Harness initial="2026-12-03" onChange={onChange} />);
    const input = screen.getByLabelText("Từ ngày");
    await userEvent.clear(input);
    await userEvent.type(input, "99/99/2026");
    await userEvent.tab();
    expect(input).toHaveValue("03/12/2026");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("picks a day from the Monday-first calendar and moves by keyboard", async () => {
    const onChange = vi.fn();
    render(<Harness initial="2026-12-03" onChange={onChange} />);
    await userEvent.click(screen.getByRole("button", { name: "Mở lịch chọn ngày" }));
    expect(screen.getByRole("dialog", { name: "Tháng 12, 2026" })).toBeInTheDocument();
    expect(screen.getAllByText(/^T[2-7]$|^CN$/).map(e => e.textContent)).toEqual(["T2", "T3", "T4", "T5", "T6", "T7", "CN"]);
    expect(screen.getByRole("button", { name: "03/12/2026" })).toHaveFocus();
    await userEvent.keyboard("{ArrowRight}{ArrowDown}{Enter}");
    expect(onChange).toHaveBeenLastCalledWith("2026-12-11");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Từ ngày")).toHaveValue("11/12/2026");
  });

  it("changes month, clears and closes with Escape", async () => {
    const onChange = vi.fn();
    render(<Harness initial="2026-12-03" onChange={onChange} />);
    await userEvent.click(screen.getByRole("button", { name: "Mở lịch chọn ngày" }));
    await userEvent.click(screen.getByRole("button", { name: "Tháng sau" }));
    expect(screen.getByRole("dialog", { name: "Tháng 1, 2027" })).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Mở lịch chọn ngày" }));
    await userEvent.click(screen.getByRole("button", { name: "Xóa" }));
    expect(onChange).toHaveBeenLastCalledWith("");
    expect(screen.getByLabelText("Từ ngày")).toHaveValue("");
  });

  it("reads 24-hour times", () => {
    expect(parseTypedTime("9:05")).toBe("09:05");
    expect(parseTypedTime("0905")).toBe("09:05");
    expect(parseTypedTime("23")).toBe("23:00");
    expect(parseTypedTime("24:00")).toBeNull();
    expect(parseTypedTime("12:60")).toBeNull();
  });

  it("combines the calendar day and a typed time into the datetime-local format", async () => {
    const onChange = vi.fn();
    function TimeHarness() {
      const [value, setValue] = useState("2026-12-16T02:50");
      return <><label htmlFor="t">Từ thời điểm</label><DateTimeField id="t" value={value} onChange={v => { setValue(v); onChange(v); }} /></>;
    }
    render(<TimeHarness />);
    expect(screen.getByLabelText("Từ thời điểm")).toHaveValue("16/12/2026");
    const time = screen.getByLabelText("Giờ (24 giờ)");
    expect(time).toHaveValue("02:50");
    await userEvent.clear(time);
    await userEvent.type(time, "14:30{Enter}");
    expect(onChange).toHaveBeenLastCalledWith("2026-12-16T14:30");
    await userEvent.click(screen.getByRole("button", { name: "Mở lịch chọn ngày" }));
    await userEvent.click(screen.getByRole("button", { name: "18/12/2026" }));
    expect(onChange).toHaveBeenLastCalledWith("2026-12-18T14:30");
    await userEvent.click(screen.getByRole("button", { name: "Mở lịch chọn ngày" }));
    await userEvent.click(screen.getByRole("button", { name: "Xóa" }));
    expect(onChange).toHaveBeenLastCalledWith("");
    expect(time).toBeDisabled();
  });
});
