import { expect, it } from "vitest";
import { normalizeMath } from "./answerMath";

it.each([
  ["\\(O(n \\log n)\\)", "$$O(n \\log n)$$"],
  ["Ta có $x^2$ và $n$.", "Ta có $$x^2$$ và $$n$$."],
  ["\\[ a = b \\]", "$$\na = b\n$$"],
  ["$$a = b$$", "$$\na = b\n$$"],
  ["  \\[\n  a = b\n  \\]", "  $$\n  a = b\n  $$"],
  ["giá trị \\[a=b\\] ở giữa câu", "giá trị $$a=b$$ ở giữa câu"],
])("reads %j as a formula", (input, output) => expect(normalizeMath(input)).toBe(output));

it.each([
  "Tổng giá trị: 36$, đổi tiền mệnh giá 10, 6, 1$",
  "Từ $5 đến $10 mỗi tháng",
  "Giá $5+$10",
  "`$x^2$` và \n```\n\\(a\\) $n$\n```",
  "Biến $PATH và $HOME",
])("leaves %j alone", text => expect(normalizeMath(text)).toBe(text));
