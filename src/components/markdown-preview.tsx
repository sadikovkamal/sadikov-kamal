import ReactMarkdown from "react-markdown";
import remarkMath from "remark-math";
import remarkGfm from "remark-gfm";
import rehypeKatex from "rehype-katex";
import rehypeSanitize from "rehype-sanitize";
import rehypeHighlight from "rehype-highlight";
import type { Root } from "mdast";
import { cn } from "@/lib/utils";
import { sanitizeSchema } from "@/lib/markdown/sanitize-schema";

/**
 * A paragraph that is nothing but a one-line `$$…$$` is display math the
 * author wrote inline (the WYSIWYG editor serializes display formulas that
 * way). remark-math still parses it as inline math, so it would hug the left
 * margin; centre the paragraph to match the editor.
 */
function remarkCenterLoneMath() {
  return (tree: Root, file: { value: unknown }) => {
    const src = typeof file.value === "string" ? file.value : "";
    for (const node of tree.children) {
      if (node.type !== "paragraph" || node.children.length !== 1) continue;
      const only = node.children[0];
      const start = only?.position?.start.offset;
      if (only?.type !== "inlineMath" || start === undefined) continue;
      if (!src.startsWith("$$", start)) continue;
      node.data = {
        ...node.data,
        hProperties: { className: ["text-center"] },
      };
    }
  };
}

const REMARK_PLUGINS = [remarkGfm, remarkMath, remarkCenterLoneMath];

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
        remarkPlugins={REMARK_PLUGINS}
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
