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
        // Tailwind Typography plugin (loaded via @plugin in globals.css)
        "prose prose-slate max-w-none dark:prose-invert",
        // Display math: room to breathe + horizontal scroll on narrow screens
        "[&_.katex-display]:my-4 [&_.katex-display]:overflow-x-auto",
        // Responsive images
        "[&_img]:max-w-full [&_img]:rounded-md [&_img]:border",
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
