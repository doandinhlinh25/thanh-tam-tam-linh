import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import AnswerMarkdown from "./AnswerMarkdown";

describe("AnswerMarkdown", () => {
  it("shows tables, bold text and lists instead of their symbols", () => {
    const { container } = render(<AnswerMarkdown text={"**Phân biệt [1]:**\n\n| Khái niệm | Ví dụ |\n|---|---|\n| **Same-origin** | Elgg [1] |\n\n- một\n- hai"} />);
    const table = screen.getByRole("table");
    expect(within(table).getByRole("columnheader", { name: "Khái niệm" })).toBeInTheDocument();
    expect(within(table).getByText("Same-origin").tagName).toBe("STRONG");
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(container).toHaveTextContent("Phân biệt [1]:");
    expect(container.textContent).not.toMatch(/\*\*|\|/);
  });

  it("renders formulas and survives a broken one", () => {
    const { container } = render(<AnswerMarkdown text={"Độ phức tạp \\(O(n \\log n)\\).\n\n\\[ \\frac{a}{b} \\]\n\n\\(\\frac{a\\)"} />);
    expect(container.querySelectorAll(".katex").length).toBeGreaterThanOrEqual(2);
    expect(container.querySelector(".katex-display")).not.toBeNull();
  });

  it("never runs HTML, loads images or keeps unsafe links", () => {
    const { container } = render(<AnswerMarkdown text={"<img src=x onerror=alert(1)><script>alert(1)</script>\n\n![x](https://evil.example/a.png) [xấu](javascript:alert(1)) [tốt](https://example.com) \\(\\href{javascript:alert(1)}{x}\\)"} />);
    expect(container.querySelector("img, script, iframe")).toBeNull();
    const links = Array.from(container.querySelectorAll("a"));
    expect(links.map(link => link.getAttribute("href"))).toEqual(["https://example.com"]);
    expect(links[0]).toHaveAttribute("rel", expect.stringContaining("noopener"));
  });
});
