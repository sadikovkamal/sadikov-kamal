"use client";

/**
 * ProblemBodyEditor — the WYSIWYG math editing surface.
 *
 * A controlled component: `value` (body_md) in, `onChange` (body_md) out. It
 * mounts a TipTap v3 editor on the LOCKED schema (schema/extensions.ts), so the
 * document can only ever contain the six allowed node types — pasting rich HTML
 * (bold/lists/tables) is dropped to plain paragraphs/text by the schema itself.
 *
 * The single bordered surface IS the rendered view (no separate preview pane).
 * The header row hosts the formula toolbar, the image-upload control, and the
 * right-aligned source ("Manba") toggle.
 *
 * ── Controlled-value reconciliation ────────────────────────────────────────
 * `onUpdate` serializes the doc back to markdown and calls `onChange`. When the
 * `value` prop changes from OUTSIDE (edit-form load, or the source toggle
 * writing new md) AND differs from the editor's current serialization, we push
 * it in with `setContent(..., false)`. The diff guard is essential — without it
 * every keystroke (which round-trips through `onChange` → parent → `value`)
 * would reset the document and jump the cursor.
 *
 * ── SSR ────────────────────────────────────────────────────────────────────
 * This module registers no browser-only globals at import time, but it is meant
 * to be loaded via `dynamic(..., { ssr: false })` (it embeds MathLive). We pass
 * `immediatelyRender: false` so `useEditor` defers creation to the client and
 * never produces a hydration mismatch; the hook then returns `Editor | null`.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { IMAGE_ACCEPT } from "@/lib/storage/image-mime";
import { useEditor, EditorContent, type Editor } from "@tiptap/react";
import { ImagePlus, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { uploadImageAction } from "@/app/admin/_actions/upload-image";
import {
  resolveImageRefs,
  relativizeImageRefs,
  toImageRef,
} from "@/lib/storage/image-ref";
import { imageSizeError } from "@/lib/storage/image-upload";
import { editorExtensions } from "./schema/extensions";
import { markdownToDoc } from "./markdown/markdown-to-doc";
import { docToMarkdown } from "./markdown/doc-to-markdown";
import { FormulaToolbar } from "./toolbar/formula-toolbar";
import { SourceToggle, type EditorMode } from "./source-mode/source-toggle";
import { tryEnterVisual } from "./source-mode/guard";
import { SlashMenu } from "./ui/slash-menu";
import { BubbleToolbar } from "./ui/bubble-toolbar";
import { BlockHandle } from "./ui/block-handle";
import { TableControls } from "./ui/table-controls";
import { MATH_COMMANDS, TEXT_COMMANDS, type BlockCommand } from "./ui/commands";
import { cn } from "@/lib/utils";

export type { BlockCommand } from "./ui/commands";

// CodeMirror-based source editor: only rendered in "Manba" (source) mode,
// so it is split out of the visual editor's bundle.
const MarkdownEditor = dynamic(
  () => import("@/components/markdown-editor").then((m) => m.MarkdownEditor),
  { ssr: false },
);

export interface ProblemBodyEditorProps {
  value: string; // body_md (portable form: image refs are `r2:<storageKey>`)
  onChange: (next: string) => void;
  uploadPrefix: string; // "problems/draft" | "problems/{id}"
  /**
   * Current R2 public base URL (e.g. `https://pub-xxx.r2.dev`). Used ONLY to
   * resolve portable `r2:<key>` image refs to absolute URLs for in-editor
   * display, and to relativise them back on serialize. Persisted body_md
   * never contains an absolute R2 URL — see lib/storage/image-ref.ts.
   */
  r2PublicUrl?: string;
  minHeight?: string;
  /**
   * When `false`, the editor's OWN image-insertion UI is hidden — the header
   * "Rasm yuklash" button (both visual and source mode) and drag-drop upload.
   * Inline image RENDERING (the image node-view) is unaffected and always on.
   *
   * The problem form sets this to `false` because it owns a separate standalone
   * `image` field (ImageUploadField) and must not present two competing
   * image-insert controls. Defaults to `true` for standalone/other consumers.
   */
  enableImageInsertion?: boolean;
  /**
   * Extra "/" menu entries supplied by the host (e.g. the course point editor
   * adds Video / Masala / Test steps). They run with the slash text removed.
   */
  extraCommands?: BlockCommand[];
  /**
   * "card" (default) frames the editor with a border and toolbar header;
   * "document" drops the frame so it reads as part of a Notion-like page;
   * "inline" is the same for short fields (no block gutter).
   */
  variant?: "card" | "document" | "inline";
  /** Accessible name of the editing surface. */
  ariaLabel?: string;
}

export function ProblemBodyEditor({
  value,
  onChange,
  uploadPrefix,
  r2PublicUrl = "",
  minHeight = "240px",
  enableImageInsertion = true,
  extraCommands,
  variant = "card",
  ariaLabel = "Matn muharriri",
}: ProblemBodyEditorProps) {
  const [scrollEl, setScrollEl] = useState<HTMLDivElement | null>(null);
  const [imagePicker, setImagePicker] = useState<HTMLInputElement | null>(null);
  // Whole-document mode. Both modes read/write the SAME `value`/`onChange` —
  // two views of one markdown string. Default visual for first-time users.
  const [mode, setMode] = useState<EditorMode>("visual");
  // Inline error shown when a guarded source → visual switch is refused.
  const [switchError, setSwitchError] = useState<string | null>(null);
  // Keep the latest serialized markdown the editor produced, so the external
  // reconciliation effect can tell a genuine outside change from an echo of our
  // own onChange.
  const lastEmittedRef = useRef<string>(value);
  // Stable ref to onChange so the editor's onUpdate closure never goes stale.
  const onChangeRef = useRef(onChange);
  // Stable ref to uploadPrefix for the drop handler (captured once in useEditor).
  const uploadPrefixRef = useRef(uploadPrefix);
  // Stable ref so the config-time handleDrop closure can read the latest flag.
  const enableImageInsertionRef = useRef(enableImageInsertion);
  // Stable ref to the R2 base so the onUpdate closure relativises with the
  // current value without being recreated.
  const r2PublicUrlRef = useRef(r2PublicUrl);
  // Stable ref to the editor itself, so config-time closures (handleDrop) can
  // reach the live instance once it's created.
  const editorRef = useRef<Editor | null>(null);
  useEffect(() => {
    onChangeRef.current = onChange;
    uploadPrefixRef.current = uploadPrefix;
    enableImageInsertionRef.current = enableImageInsertion;
    r2PublicUrlRef.current = r2PublicUrl;
  });

  const editor = useEditor({
    extensions: editorExtensions,
    // Resolve portable `r2:` refs to absolute URLs so the in-editor <img>
    // nodes actually load; serialize relativises them back (see onUpdate).
    content: markdownToDoc(resolveImageRefs(value, r2PublicUrl)),
    immediatelyRender: false,
    editorProps: {
      attributes: {
        // Min-height + padding live here so the contenteditable area itself is
        // the click target / scroll container.
        class:
          variant === "inline"
            ? "pbe-content prose max-w-none focus:outline-none py-2 px-3"
            : "pbe-content prose max-w-none focus:outline-none py-3 pr-4 pl-4 [@media(hover:hover)]:pl-12",
        style: `min-height:${minHeight}`,
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": ariaLabel,
      },
      // Drag-and-drop image upload: upload the dropped image(s) and insert an
      // `image` node at the drop position. Returning true tells ProseMirror we
      // handled the drop (don't fall back to default file handling).
      handleDrop(view, event) {
        // When the consumer owns image insertion elsewhere, let ProseMirror
        // handle the drop as usual (no upload), so we don't expose a second
        // image-insert path.
        if (!enableImageInsertionRef.current) return false;
        const dt = (event as DragEvent).dataTransfer;
        const files = Array.from(dt?.files ?? []).filter((f) =>
          f.type.startsWith("image/")
        );
        const file = files[0];
        if (!file) return false;
        event.preventDefault();
        const coords = view.posAtCoords({
          left: (event as DragEvent).clientX,
          top: (event as DragEvent).clientY,
        });
        const pos = coords?.pos;
        const ed = editorRef.current;
        if (!ed) return true;
        // Upload only the first image (at-most-one convention).
        void uploadAndInsert(ed, file, uploadPrefixRef.current, pos);
        return true;
      },
    },
    onUpdate({ editor }) {
      // Persist the PORTABLE form: turn any absolute R2 URL the editor holds
      // (from an upload or a just-resolved load) back into `r2:<key>`.
      const md = relativizeImageRefs(
        docToMarkdown(editor.getJSON()),
        r2PublicUrlRef.current
      );
      lastEmittedRef.current = md;
      onChangeRef.current(md);
    },
  });

  // Keep the editor ref current for config-time closures (handleDrop).
  useEffect(() => {
    editorRef.current = editor;
  }, [editor]);

  // External-update reconciliation (the classic controlled-editor pitfall).
  useEffect(() => {
    if (!editor) return;
    // Echo of our own keystroke → ignore (would reset the cursor).
    if (value === lastEmittedRef.current) return;
    // A real outside change only if it also differs from what's on screen.
    // Compare in the same PORTABLE representation `value` uses.
    const current = relativizeImageRefs(
      docToMarkdown(editor.getJSON()),
      r2PublicUrl
    );
    if (value === current) return;
    lastEmittedRef.current = value;
    // TipTap v3: setContent takes (content, options). `emitUpdate:false` avoids
    // emitting another update from this programmatic change (would loop).
    editor.commands.setContent(markdownToDoc(resolveImageRefs(value, r2PublicUrl)), {
      emitUpdate: false,
    });
  }, [editor, value, r2PublicUrl]);

  // Mode switch with the guarded source → visual sync.
  const requestMode = useCallback(
    (next: EditorMode) => {
      if (next === mode) return;

      // visual → source is always safe: `value` is already the serialized
      // markdown the visual editor emitted. If a formula was mid-edit, clicking
      // the toggle blurred the MathField first, firing its focusout → commit →
      // onChange, so the latest latex is already captured in `value`.
      if (next === "source") {
        setSwitchError(null);
        setMode("source");
        return;
      }

      // source → visual is GUARDED: dry-run the conversion; never drop text.
      const result = tryEnterVisual(value);
      if (!result.ok) {
        setSwitchError(
          "Manba matnida xato bor — vizual rejimga o'tib bo'lmadi. Tuzating yoki manba rejimida saqlang."
        );
        return; // stay in source mode
      }
      setSwitchError(null);
      // The editor re-inits from `value` via the reconciliation effect above
      // (source edits may have changed `value` while it stayed mounted).
      setMode("visual");
    },
    [mode, value]
  );

  // Source-mode onChange wrapper: as the user fixes the markdown, clear a stale
  // switch error the moment the text would convert cleanly. Done here (not in an
  // effect) so we never call setState synchronously inside an effect body.
  const handleSourceChange = useCallback(
    (next: string) => {
      if (switchError && tryEnterVisual(next).ok) {
        setSwitchError(null);
      }
      onChange(next);
    },
    [switchError, onChange]
  );

  const slashCommands = useMemo<BlockCommand[]>(() => {
    const list = [...TEXT_COMMANDS, ...MATH_COMMANDS];
    if (enableImageInsertion) {
      list.push({
        id: "image",
        label: "Rasm",
        description: "PNG, JPG yoki WEBP yuklash",
        group: "Matematika va media",
        glyph: "▣",
        keywords: ["image", "rasm", "surat", "chizma"],
        run: () => imagePicker?.click(),
      });
    }
    return [...list, ...(extraCommands ?? [])];
  }, [enableImageInsertion, extraCommands, imagePicker]);

  // "inline": a short field (test option) — floating toolbar, no block gutter.
  const isDocument = variant === "document" || variant === "inline";

  return (
    <div
      className={cn(
        "pbe-root group/pbe",
        isDocument
          ? "relative rounded-xl"
          : "overflow-hidden rounded-2xl bg-card ring-1 ring-foreground/10 focus-within:ring-accent-brand/40 transition-shadow"
      )}
    >
      <header
        className={cn(
          "flex flex-wrap items-center gap-2 px-2 py-1.5",
          isDocument
            ? // Floats above the block while it is being edited; no layout shift.
              "invisible absolute right-0 bottom-full z-30 mb-1 max-w-full rounded-xl bg-popover/95 opacity-0 shadow-[0_12px_30px_-14px_rgb(22_27_46/0.35)] ring-1 ring-foreground/10 backdrop-blur transition-opacity group-focus-within/pbe:visible group-focus-within/pbe:opacity-100"
            : "min-h-11 border-b bg-muted/40"
        )}
      >
        {mode === "visual" ? (
          <>
            <FormulaToolbar editor={editor} />
            {enableImageInsertion && (
              <>
                <span className="mx-1 h-5 w-px bg-foreground/10" aria-hidden />
                <ImageUploadButton editor={editor} uploadPrefix={uploadPrefix} onPicker={setImagePicker} />
              </>
            )}
            {editor && <TableControls editor={editor} />}
          </>
        ) : (
          enableImageInsertion && (
            <SourceImageUploadButton value={value} onChange={onChange} uploadPrefix={uploadPrefix} />
          )
        )}

        <div className="ml-auto flex items-center gap-2">
          {mode === "visual" && (
            <span className="hidden text-[11px] text-muted-foreground xl:inline">
              <kbd className="rounded border bg-card px-1 font-mono">/</kbd> bloklar ·{" "}
              <kbd className="rounded border bg-card px-1 font-mono">⌥↑↓</kbd> ko&apos;chirish
            </span>
          )}
          <SourceToggle mode={mode} onChange={requestMode} />
        </div>
      </header>

      {switchError && (
        <p role="alert" className="border-b bg-destructive/5 px-4 py-2 text-xs text-destructive">
          {switchError}
        </p>
      )}

      <div ref={setScrollEl} className="relative overflow-auto">
        {/* The visual editor stays mounted across modes (preserving undo
            history); we only swap which view is shown. Source mode edits the
            same `value`, and the reconciliation effect re-syncs the visual
            document when we flip back. */}
        <div hidden={mode !== "visual"}>
          {editor ? (
            <>
              <EditorContent editor={editor} />
              {variant !== "inline" && <BlockHandle editor={editor} container={scrollEl} />}
              <SlashMenu editor={editor} commands={slashCommands} />
              <BubbleToolbar editor={editor} />
            </>
          ) : (
            <div className="space-y-2 px-4 py-4" style={{ minHeight }} aria-busy="true">
              <span className="sr-only">Muharrir yuklanmoqda…</span>
              <div className="skeleton h-3 w-4/5" />
              <div className="skeleton h-3 w-3/5" />
              <div className="skeleton h-3 w-2/3" />
            </div>
          )}
        </div>
        {mode === "source" && (
          <MarkdownEditor
            value={value}
            onChange={handleSourceChange}
            uploadPrefix={uploadPrefix}
            minHeight={minHeight}
          />
        )}
      </div>
    </div>
  );
}

/**
 * Source-mode image upload. There is no ProseMirror document here, so we insert
 * the literal `![alt](url)` markdown into `value` (appended on its own line) and
 * call `onChange`. CodeMirror's own drag-drop already inserts at the cursor; this
 * header button mirrors the visual mode's "Rasm yuklash" for feature parity.
 */
function SourceImageUploadButton({
  value,
  onChange,
  uploadPrefix,
}: {
  value: string;
  onChange: (next: string) => void;
  uploadPrefix: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onFile = useCallback(
    async (file: File) => {
      const sizeErr = imageSizeError(file);
      if (sizeErr) {
        setError(sizeErr);
        // Clear the input so re-picking the SAME file re-triggers onChange.
        if (inputRef.current) inputRef.current.value = "";
        return;
      }
      setUploading(true);
      setError(null);
      try {
        const fd = new FormData();
        fd.append("file", file);
        fd.append("prefix", uploadPrefix);
        const res = await uploadImageAction(fd);
        if (!("success" in res) || !res.success) {
          setError(("error" in res && res.error) || "Yuklab bo'lmadi");
          return;
        }
        // Persist the portable ref, not an absolute URL (source mode writes
        // straight into body_md, bypassing the visual serializer).
        const snippet = `![${file.name}](${toImageRef(res.storageKey)})`;
        const sep = value.length === 0 || value.endsWith("\n") ? "" : "\n";
        onChange(`${value}${sep}${snippet}\n`);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Yuklab bo'lmadi");
      } finally {
        setUploading(false);
        if (inputRef.current) inputRef.current.value = "";
      }
    },
    [value, onChange, uploadPrefix]
  );

  return (
    <div className="flex items-center gap-2">
      <input
        ref={inputRef}
        type="file"
        accept={IMAGE_ACCEPT}
        className="sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void onFile(f);
        }}
      />
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={uploading}
        title="Rasm yuklash"
        aria-label="Rasm yuklash"
        onClick={() => inputRef.current?.click()}
      >
        {uploading ? (
          <Loader2 data-icon="inline-start" className="animate-spin" />
        ) : (
          <ImagePlus data-icon="inline-start" />
        )}
        <span className="hidden md:inline">
          {uploading ? "Yuklanmoqda…" : "Rasm yuklash"}
        </span>
      </Button>
      {error && <span className="text-xs text-destructive">{error}</span>}
    </div>
  );
}

/**
 * Upload an image file via the shared server action and insert an `image` node
 * at the given position (or the current selection if `pos` is omitted).
 *
 * At-most-one-image convention: the single-problem form treats the body image as
 * a single slot. We mirror that here — if an `image` node already exists in the
 * doc we REPLACE it rather than appending a second one.
 */
async function uploadAndInsert(
  editor: Editor,
  file: File,
  uploadPrefix: string,
  pos?: number
): Promise<string | null> {
  // Block oversize images before they hit the server action (clear message
  // instead of a confusing failure at the server-action body limit).
  const sizeErr = imageSizeError(file);
  if (sizeErr) return sizeErr;
  const fd = new FormData();
  fd.append("file", file);
  fd.append("prefix", uploadPrefix);
  const res = await uploadImageAction(fd);
  if (!("success" in res) || !res.success) {
    return ("error" in res && res.error) || "Yuklab bo'lmadi";
  }

  const imageNode = {
    type: "image",
    attrs: { src: res.publicUrl, alt: file.name },
  };

  // Find an existing image to replace (at-most-one convention).
  let existingPos: number | null = null;
  editor.state.doc.descendants((node, nodePos) => {
    if (existingPos === null && node.type.name === "image") {
      existingPos = nodePos;
      return false;
    }
    return undefined;
  });

  if (existingPos !== null) {
    const at = existingPos;
    editor
      .chain()
      .focus()
      .command(({ tr }) => {
        tr.replaceWith(
          at,
          at + 1,
          editor.schema.nodeFromJSON(imageNode)
        );
        return true;
      })
      .run();
    return null;
  }

  const chain = editor.chain().focus();
  if (typeof pos === "number") chain.setTextSelection(pos);
  chain.insertContent(imageNode).run();
  return null;
}

function ImageUploadButton({
  editor,
  uploadPrefix,
  onPicker,
}: {
  editor: Editor | null;
  uploadPrefix: string;
  /** Lets the "/" menu's "Rasm" entry open the same file picker. */
  onPicker?: (el: HTMLInputElement | null) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onFile = useCallback(
    async (file: File) => {
      if (!editor) return;
      setUploading(true);
      setError(null);
      try {
        const err = await uploadAndInsert(editor, file, uploadPrefix);
        if (err) setError(err);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Yuklab bo'lmadi");
      } finally {
        setUploading(false);
        if (inputRef.current) inputRef.current.value = "";
      }
    },
    [editor, uploadPrefix]
  );

  return (
    <div className="flex items-center gap-2">
      <input
        ref={(el) => {
          inputRef.current = el;
          onPicker?.(el);
        }}
        type="file"
        accept={IMAGE_ACCEPT}
        className="sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void onFile(f);
        }}
      />
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={!editor || uploading}
        title="Rasm yuklash"
        aria-label="Rasm yuklash"
        onClick={() => inputRef.current?.click()}
      >
        {uploading ? (
          <Loader2 data-icon="inline-start" className="animate-spin" />
        ) : (
          <ImagePlus data-icon="inline-start" />
        )}
        <span className="hidden md:inline">
          {uploading ? "Yuklanmoqda…" : "Rasm yuklash"}
        </span>
      </Button>
      {error && <span className="text-xs text-destructive">{error}</span>}
    </div>
  );
}
