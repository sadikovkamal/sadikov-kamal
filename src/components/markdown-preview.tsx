import ReactMarkdown from "react-markdown";
import remarkMath from "remark-math";
import remarkGfm from "remark-gfm";
import rehypeKatex from "rehype-katex";
import rehypeSanitize from "rehype-sanitize";
import rehypeHighlight from "rehype-highlight";
import { cn } from "@/lib/utils";
import { sanitizeSchema } from "@/lib/markdown/sanitize-schema";

export interface MarkdownPreviewProps {
  source: string;
  className?: string;
}

export function MarkdownPreview({ source, className }: MarkdownPreviewProps) {
  return (
    <div
      className={cn(
        // Tailwind Typography plugin (loaded via @plugin in globals.css);
        // its colour vars are mapped to Grafit tokens in globals.css, so no
        // prose-slate / dark:prose-invert here. Pass `read` for the 16/27,
        // 68ch reading column (problem statements, solutions).
        "prose max-w-none text-ink [&.read]:max-w-[68ch] [&.read]:leading-[27px]",
        // Display math: room to breathe + horizontal scroll on narrow screens
        "[&_.katex-display]:my-4 [&_.katex-display]:overflow-x-auto [&_.katex-display]:overflow-y-hidden [&_.katex-display]:py-1",
        // Responsive images: 1px line, 8px radius
        "[&_img]:max-w-full [&_img]:rounded-[8px] [&_img]:border [&_img]:border-line",
        // Tables and code blocks scroll instead of widening the page
        "[&_pre]:max-w-full [&_pre]:overflow-x-auto [&_pre]:rounded-[8px] [&_pre]:border [&_pre]:border-line [&_table]:block [&_table]:max-w-full [&_table]:overflow-x-auto",
        // highlight.js ships a light theme; let the Grafit pre surface show
        "[&_.hljs]:bg-transparent [&_.hljs]:text-ink",
        className
      )}
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        // Sanitize must run AFTER katex/highlight so it sees their output
        // and can be permitted by our schema; running it first would strip
        // the markdown source itself.
        rehypePlugins={[
          rehypeKatex,
          rehypeHighlight,
          [rehypeSanitize, sanitizeSchema],
        ]}
      >
        {source}
      </ReactMarkdown>
    </div>
  );
}
