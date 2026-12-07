"use client";

import "katex/dist/katex.min.css";
import { memo } from "react";
import ReactMarkdown from "react-markdown";
import remarkMath from "remark-math";
import remarkGfm from "remark-gfm";
import rehypeKatex from "rehype-katex";
import rehypeSanitize from "rehype-sanitize";
import { sanitizeSchema } from "@/lib/markdown/sanitize-schema";

const REMARK = [remarkGfm, remarkMath];
const REHYPE: React.ComponentProps<typeof ReactMarkdown>["rehypePlugins"] = [
  rehypeKatex,
  [rehypeSanitize, sanitizeSchema],
];

/**
 * MarkdownPreview for the Mini App: same markdown + KaTeX + sanitize
 * pipeline, minus rehype-highlight (code blocks don't occur in lessons
 * and highlight.js is the heaviest part). No editor code.
 *
 * Memoized: the pipeline is the costly part of a test screen, and its
 * props are primitives — picking a radio must not re-render every option.
 * Wide content (tables, long formulas) scrolls inside its own box, so the
 * page never scrolls sideways; use-swipe.ts leaves such boxes alone.
 */
export const TgMarkdown = memo(function TgMarkdown({
  source,
  className = "",
}: {
  source: string;
  className?: string;
}) {
  return (
    <div
      // Prose colors follow the Telegram theme (TelegramProvider sets the tokens).
      className={`prose max-w-none min-w-0 overflow-x-auto overflow-y-hidden [overflow-wrap:anywhere] [--tw-prose-body:var(--foreground)] [--tw-prose-headings:var(--foreground)] [--tw-prose-bold:var(--foreground)] [--tw-prose-links:var(--accent-brand)] [--tw-prose-quotes:var(--foreground)] [--tw-prose-code:var(--foreground)] [--tw-prose-counters:var(--muted-foreground)] [--tw-prose-bullets:var(--muted-foreground)] [--tw-prose-hr:var(--border)] [--tw-prose-th-borders:var(--border)] [--tw-prose-td-borders:var(--border)] [&_.katex-display]:overflow-x-auto [&_.katex-display]:overflow-y-hidden [&_table]:block [&_table]:max-w-full [&_table]:[overflow-wrap:normal] [&_table]:[word-break:normal] [&_table]:overflow-x-auto [&_img]:max-w-full [&_img]:rounded-md ${className}`}
    >
      <ReactMarkdown remarkPlugins={REMARK} rehypePlugins={REHYPE}>
        {source}
      </ReactMarkdown>
    </div>
  );
});
