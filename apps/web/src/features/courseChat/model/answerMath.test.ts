import { expect, it } from "vitest";
import { normalizeMath } from "./answerMath";

it.each([
  ["\\(O(n \\log n)\\)", "$$O(n \\log n)$$"],
  ["Ta có $x^2$ và $n$.", "Ta có $$x^2$$ và $$n$$."],
  ["\\[ a = b \\]", "$$\na = b\n$$"],
  ["$$a = b$$", "$$\na = b\n$$"],
  ["  \\[\n  a = b\n  \\]", "  $$\n  a = b\n  $$"],
  ["giá trị \\[a=b\\] ở giữa câu", "giá trị $$a=b$$ ở giữa câu"],
  ["$2n$ phần tử", "$$2n$$ phần tử"],
  ["\\(a\n+ b\\)", "$$a + b$$"],
  ["\\[a\\] và \\[b\\]", "$$a$$ và $$b$$"],
  ["\\begin{align}\na &= b\n\\end{align}", "$$\n\\begin{align}\na &= b\n\\end{align}\n$$"],
  ["$$\n\\begin{align}\na\n\\end{align}\n$$", "$$\n\\begin{align}\na\n\\end{align}\n$$"],
  ["| \\(|x|\\) | b |", "| $$\\vert x\\vert$$ | b |"],
])("reads %j as a formula", (input, output) => expect(normalizeMath(input)).toBe(output));

it.each([
  "Tổng giá trị: 36$, đổi tiền mệnh giá 10, 6, 1$",
  "Từ $5 đến $10 mỗi tháng",
  "Giá $5+$10",
  "`$x^2$` và \n```\n\\(a\\) $n$\n```",
  "1. $$\n   \\begin{cases}\n   x+y=1\n   \\end{cases}\n   $$\n2. b",
  "Ta có: $$\n\\begin{cases}\nx=1\n\\end{cases}\n$$ xong",
  "~~~\n$x^2$\n~~~",
  "`` `$x^2$` ``",
  "[nguồn](https://x.example/?q=$a_b$)",
  "$$a=b$$ (1)\n\n- mục một\n\n$$c=d$$.",
  "Biến $PATH và $HOME",
])("leaves %j alone", text => expect(normalizeMath(text)).toBe(text));

it("keeps the text between two formulas", () => {
  expect(normalizeMath("\\[x\\] là biến.\n\n**Đoạn hai**\n\n\\[y=1\\]")).toBe("$$x$$ là biến.\n\n**Đoạn hai**\n\n$$\ny=1\n$$");
});

it("stays fast on a long, unclosed answer", () => {
  const start = performance.now();
  for (const piece of ["$$a\n", "\\[\n", "\\(a ", "$a ", "\\begin{align}\n"]) normalizeMath(piece.repeat(4000));
  expect(performance.now() - start).toBeLessThan(5000);
});
