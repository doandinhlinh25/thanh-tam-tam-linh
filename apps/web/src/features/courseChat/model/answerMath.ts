/** Text that reads as a formula rather than as a price: a command, an operator, or one symbol. */
const formula = (body: string) => /[\\^_=<>+*/|]/.test(body) || /^[A-Za-z]$/.test(body) || /^[A-Za-z]\([^)]*\)$/.test(body);

function convert(text: string): string {
  return text
    // \[ … \] and $$ … $$ that start a line become a display block, keeping the list indentation.
    .replace(/^([ \t]*)(?:\\\[([\s\S]+?)\\\]|\$\$([\s\S]+?)\$\$)[ \t]*$/gm, (_all, indent: string, bracket?: string, dollars?: string) => {
      const lines = (bracket ?? dollars ?? "").trim().split("\n").map(line => indent + line.trim());
      return `${indent}$$\n${lines.join("\n")}\n${indent}$$`;
    })
    .replace(/\\\[([\s\S]+?)\\\]/g, (_all, body: string) => `$$${body.trim().replace(/\s*\n\s*/g, " ")}$$`)
    .replace(/\\\((.+?)\\\)/g, (_all, body: string) => `$$${body.trim()}$$`)
    // A single dollar is math only when it cannot be money ("36$", "$5 và $10").
    .replace(/(?<![\\$\w])\$(?![\s$])([^$\n]+?)(?<![\s\\])\$(?![$\w])/g, (all, body: string) => formula(body) ? `$$${body}$$` : all);
}

/** Rewrites the LaTeX delimiters models use to the `$$` form the Markdown parser reads. Code is left alone. */
export function normalizeMath(answer: string): string {
  return answer.split(/(```[\s\S]*?(?:```|$)|`[^`\n]+`)/g).map((part, index) => index % 2 ? part : convert(part)).join("");
}
