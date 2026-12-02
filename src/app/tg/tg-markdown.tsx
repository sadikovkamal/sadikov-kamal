"use client";

import "katex/dist/katex.min.css";
import ReactMarkdown from "react-markdown";
import remarkMath from "remark-math";
import remarkGfm from "remark-gfm";
import rehypeKatex from "rehype-katex";
import rehypeSanitize from "rehype-sanitize";
import { sanitizeSchema } from "@/lib/markdown/sanitize-schema";

/**
 * MarkdownPreview for the Mini App: same markdown + KaTeX + sanitize
 * pipeline, minus rehype-highlight (code blocks don't occur in lessons
 * and highlight.js is the heaviest part). No editor code.
 */
export function TgMarkdown({ source, className = "" }: { source: string; className?: string }) {
  return (
    <div
      // Prose colors follow the Telegram theme (TelegramProvider sets the tokens).
      className={`prose max-w-none [--tw-prose-body:var(--foreground)] [--tw-prose-headings:var(--foreground)] [--tw-prose-bold:var(--foreground)] [--tw-prose-links:var(--accent-brand)] [&_.katex-display]:overflow-x-auto [&_img]:max-w-full [&_img]:rounded-md ${className}`}
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex, [rehypeSanitize, sanitizeSchema]]}
      >
        {source}
      </ReactMarkdown>
    </div>
  );
}
