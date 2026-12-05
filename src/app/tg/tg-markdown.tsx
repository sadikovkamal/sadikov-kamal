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
      // Prose colors come from the Grafit tokens (globals.css .prose), which
      // follow Telegram's light/dark scheme via TelegramProvider.
      className={`prose max-w-none [&_.katex-display]:overflow-x-auto [&_.katex-display]:overflow-y-hidden [&_.katex-display]:py-1 [&_.katex]:text-[1.05em] [&_img]:max-w-full [&_img]:rounded-[10px] [&_img]:border [&_img]:border-line [&_a]:text-acc-ink [&_table]:block [&_table]:overflow-x-auto ${className}`}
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
