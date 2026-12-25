/** Text that reads as a formula rather than as a price: a command, an operator, or one symbol. */
const formula = (body: string) => /[\\^_=<>+*/|]/.test(body) || /^\d*[A-Za-z]$/.test(body) || /^[A-Za-z]\([^)]*\)$/.test(body);

// A formula never runs past its own closing mark or a blank line, so text between two formulas is safe.
const BRACKET = String.raw`\\\[((?:(?!\\\]|\n[ \t]*\n)[\s\S])+?)\\\]`;
const DOLLARS = String.raw`\$\$((?:(?!\$\$|\n[ \t]*\n)[\s\S])+?)\$\$`;
const PAREN = String.raw`\\\(((?:(?!\\\)|\n[ \t]*\n)[\s\S])+?)\\\)`;
const ENVIRONMENT = String.raw`(?<body>\\begin\{(?<name>[a-z]+\*?)\}(?:(?!\n[ \t]*\n)[\s\S])+?\\end\{\k<name>\})`;
const display = new RegExp(String.raw`^([ \t]*)(?:${BRACKET}|${DOLLARS})[ \t]*$`, "gm");
// Existing formulas match first, so an environment already inside one is left alone.
const environment = new RegExp(String.raw`${BRACKET}|${DOLLARS}|^(?<indent>[ \t]*)${ENVIRONMENT}[ \t]*$`, "gm");
const inlineBracket = new RegExp(BRACKET, "g");
const inlineParen = new RegExp(PAREN, "g");
const oneLine = (body: string) => `$$${body.trim().replace(/\s*\n\s*/g, " ")}$$`;

const asBlock = (indent: string, body: string) =>
  `${indent}$$\n${body.trim().split("\n").map(line => indent + line.trim()).join("\n")}\n${indent}$$`;

function convert(text: string): string {
  return text
    // A bar inside a formula would otherwise split the table cell.
    .replace(/^[ \t]*\|.*$/gm, row => row.replace(inlineParen, (_all, body: string) =>
      `\\(${body.replace(/\\\|/g, "\\Vert ").replace(/\|/g, "\\vert ")}\\)`))
    // A formula alone on its lines becomes a display block, keeping the list indentation.
    .replace(display, (_all, indent: string, bracket?: string, dollars?: string) => asBlock(indent, bracket ?? dollars ?? ""))
    .replace(environment, (all: string, ...rest: unknown[]) => {
      const { indent, body } = rest[rest.length - 1] as { indent?: string; body?: string };
      return body === undefined ? all : asBlock(indent ?? "", body);
    })
    .replace(inlineBracket, (_all, body: string) => oneLine(body))
    .replace(inlineParen, (_all, body: string) => oneLine(body))
    // A single dollar is math only when it cannot be money ("36$", "$5 và $10").
    .replace(/(?<![\\$\w])\$(?![\s$])([^$\n]+?)(?<![\s\\])\$(?![$\w])/g, (all, body: string) => formula(body) ? `$$${body}$$` : all);
}

/** Code blocks, code spans and web addresses, which must stay exactly as written. */
const literal = /(```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)|``[^\n]+?``|`[^`\n]+`|(?<!\\)\]\(https?:[^)\s]*\))/g;

/** Rewrites the LaTeX delimiters models use to the `$$` form the Markdown parser reads. */
export function normalizeMath(answer: string): string {
  return answer.split(literal).map((part, index) => index % 2 ? part : convert(part)).join("");
}
