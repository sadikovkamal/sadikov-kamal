"use client";

/**
 * ImageNodeView — renders an inline image (block atom) inside the editor.
 *
 * The canonical preview (markdown-preview.tsx via ReactMarkdown) renders R2
 * image URLs as a plain `<img>` styled `max-w-full rounded-md border`. We mirror
 * that here so the editor surface looks identical to the saved page. (We use a
 * plain `<img>` rather than next/image because the URLs are arbitrary external
 * R2 URLs and the preview pipeline does the same.)
 *
 * A small remove (×) control appears on hover / keyboard focus (always shown
 * on touch devices); clicking it deletes this node.
 * The wrapper is contentEditable={false} so ProseMirror treats the atom as
 * opaque.
 */

import { X } from "lucide-react";
import { NodeViewWrapper, type NodeViewProps } from "@tiptap/react";

export function ImageNodeView({ node, deleteNode, editor }: NodeViewProps) {
  const src: string = node.attrs.src ?? "";
  const alt: string = node.attrs.alt ?? "";
  const editable = editor?.isEditable ?? true;

  return (
    <NodeViewWrapper
      as="div"
      className="pbe-image my-3 block"
      data-pbe-image=""
    >
      <span
        contentEditable={false}
        className="group relative inline-block max-w-full"
      >
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={src}
            alt={alt}
            className="max-w-full rounded-[8px] border border-line"
            draggable={false}
          />
        ) : (
          <span className="inline-block rounded-[8px] border border-dashed border-line2 bg-s2 px-4 py-3 text-[13px] text-ink3">
            Rasm yuklanmadi
          </span>
        )}

        {editable && (
          <button
            type="button"
            aria-label="Rasmni o'chirish"
            title="Rasmni o'chirish"
            onClick={() => deleteNode()}
            className="absolute top-2 right-2 inline-flex size-11 items-center justify-center rounded-[8px] border border-line2 bg-s1 text-ink2 opacity-0 shadow-[var(--g-sh)] transition-[opacity,color,border-color] group-hover:opacity-100 hover:border-err hover:text-err focus-visible:opacity-100 [@media(hover:none)]:opacity-100 md:size-8"
          >
            <X className="size-4" aria-hidden />
          </button>
        )}
      </span>
    </NodeViewWrapper>
  );
}
