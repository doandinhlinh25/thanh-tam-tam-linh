import { memo } from "react";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import "katex/dist/katex.min.css";
import { normalizeMath } from "../model/answerMath";

const components: Components = {
  // Headings inside a bubble must not compete with the page outline.
  h1: ({ children }) => <p className="answer-heading">{children}</p>,
  h2: ({ children }) => <p className="answer-heading">{children}</p>,
  h3: ({ children }) => <p className="answer-heading">{children}</p>,
  h4: ({ children }) => <p className="answer-heading">{children}</p>,
  h5: ({ children }) => <p className="answer-heading">{children}</p>,
  h6: ({ children }) => <p className="answer-heading">{children}</p>,
  a: ({ href, children }) => /^https?:\/\//i.test(href ?? "")
    ? <a href={href} target="_blank" rel="noopener noreferrer nofollow">{children}</a>
    : <>{children}</>,
  table: ({ children }) => <div className="answer-scroll" role="region" aria-label="Bảng, có thể cuộn ngang" tabIndex={0}><table>{children}</table></div>,
};

/** Model text is untrusted: raw HTML stays text, images are never fetched and only web links are clickable. */
function AnswerMarkdown({ text }: { text: string }) {
  return (
    <div className="answer-body">
      <Markdown
        remarkPlugins={[remarkGfm, [remarkMath, { singleDollarTextMath: false }]]}
        rehypePlugins={[[rehypeKatex, { trust: false, strict: "ignore", maxSize: 20, maxExpand: 200 }]]}
        remarkRehypeOptions={{ footnoteLabel: "Chú thích", footnoteBackLabel: "Về nội dung" }}
        disallowedElements={["img"]}
        components={components}
      >{normalizeMath(text)}</Markdown>
    </div>
  );
}

export default memo(AnswerMarkdown);
