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

import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { IMAGE_ACCEPT } from "@/lib/storage/image-mime";
import { useEditor, EditorContent, type Editor } from "@tiptap/react";
import { AlertCircle, ImagePlus } from "lucide-react";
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
import "./editor.css";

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
}

export function ProblemBodyEditor({
  value,
  onChange,
  uploadPrefix,
  r2PublicUrl = "",
  minHeight = "240px",
  enableImageInsertion = true,
}: ProblemBodyEditorProps) {
  // Whole-document mode. Both modes read/write the SAME `value`/`onChange` —
  // two views of one markdown string. Default visual for first-time users.
  const [mode, setMode] = useState<EditorMode>("visual");
  // Inline error shown when a guarded source → visual switch is refused.
  const [switchError, setSwitchError] = useState<string | null>(null);
  // Drag-and-drop upload feedback (the header buttons keep their own state).
  const [dropState, setDropState] = useState<{
    uploading: boolean;
    error: string | null;
  }>({ uploading: false, error: null });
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
          "pbe-content prose max-w-none focus:outline-none px-4 py-4 sm:px-6 sm:py-5",
        style: `min-height:${minHeight}`,
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": "Masala matni",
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
        setDropState({ uploading: true, error: null });
        uploadAndInsert(ed, file, uploadPrefixRef.current, pos).then(
          (error) => setDropState({ uploading: false, error }),
          () => setDropState({ uploading: false, error: "Yuklab bo'lmadi" })
        );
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
  // Only while the visual editor is shown: in source mode the hidden document
  // would otherwise be re-parsed and rebuilt on every keystroke. Flipping back
  // to visual re-runs this effect (`mode` is a dependency) and syncs once.
  useEffect(() => {
    if (!editor || mode !== "visual") return;
    // Echo of our own keystroke → ignore (would reset the cursor).
    if (value === lastEmittedRef.current) return;
    let doc: ReturnType<typeof markdownToDoc>;
    try {
      // A real outside change only if it also differs from what's on screen.
      // Compare in the same PORTABLE representation `value` uses.
      const current = relativizeImageRefs(
        docToMarkdown(editor.getJSON()),
        r2PublicUrl
      );
      if (value === current) return;
      doc = markdownToDoc(resolveImageRefs(value, r2PublicUrl));
    } catch {
      // Unparseable markdown must never take the whole form down with it —
      // keep the current document; the source view still holds the text.
      return;
    }
    lastEmittedRef.current = value;
    // Deferred out of the effect: rebuilding React node views makes TipTap
    // call flushSync, which React forbids during a render/effect phase.
    queueMicrotask(() => {
      if (editor.isDestroyed) return;
      // TipTap v3: setContent takes (content, options). `emitUpdate:false`
      // avoids emitting another update from this programmatic change.
      editor.commands.setContent(doc, { emitUpdate: false });
    });
  }, [editor, value, r2PublicUrl, mode]);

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
          "Markdown matnida xato bor — vizual rejimga o'tib bo'lmadi. Tuzating yoki Markdown rejimida saqlang."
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

  return (
    <div className="card overflow-hidden transition-colors focus-within:border-line2">
      <header
        role="toolbar"
        aria-label="Muharrir asboblari"
        className="flex items-center gap-1 border-b border-line bg-s1 py-1 pr-1.5 pl-1"
      >
        {/* Tools scroll horizontally on narrow screens instead of wrapping
            into a tall block or overflowing the card. */}
        <div className="pbe-toolbar-scroll flex min-w-0 flex-1 items-center gap-1 overflow-x-auto overscroll-x-contain">
          {mode === "visual" ? (
            <>
              <FormulaToolbar editor={editor} />
              {enableImageInsertion && (
                <>
                  <ToolbarSeparator />
                  <ImageUploadButton
                    editor={editor}
                    uploadPrefix={uploadPrefix}
                  />
                </>
              )}
            </>
          ) : (
            <>
              <span className="subtle shrink-0 px-2 text-[12px] whitespace-nowrap">
                Formula: <code className="mono text-acc-ink">$x^2$</code>
                {" · "}
                <code className="mono text-acc-ink">$$…$$</code>
              </span>
              {enableImageInsertion && (
                <>
                  <ToolbarSeparator />
                  <SourceImageUploadButton
                    value={value}
                    onChange={onChange}
                    uploadPrefix={uploadPrefix}
                  />
                </>
              )}
            </>
          )}
        </div>

        <div className="flex shrink-0 items-center border-l border-line pl-1.5">
          <SourceToggle mode={mode} onChange={requestMode} />
        </div>
      </header>

      {switchError && (
        <p
          role="alert"
          className="flex items-start gap-2 border-b border-line bg-err-soft px-4 py-2.5 text-[12.5px] text-err"
        >
          <AlertCircle className="mt-px size-3.5 shrink-0" aria-hidden />
          {switchError}
        </p>
      )}

      {(dropState.uploading || dropState.error) && (
        <p
          role={dropState.error ? "alert" : "status"}
          className={
            dropState.error
              ? "px-4 py-2 text-xs text-destructive border-b bg-destructive/5"
              : "px-4 py-2 text-xs text-muted-foreground border-b"
          }
        >
          {dropState.error ?? "Rasm yuklanmoqda…"}
        </p>
      )}

      <div className="overflow-auto">
        {/* The visual editor stays mounted across modes (preserving undo
            history); we only swap which view is shown. Source mode edits the
            same `value`, and the reconciliation effect re-syncs the visual
            document when we flip back. */}
        <div hidden={mode !== "visual"}>
          {editor ? (
            <EditorContent editor={editor} />
          ) : (
            <div
              className="flex flex-col gap-3 px-4 py-4 sm:px-6 sm:py-5"
              style={{ minHeight }}
              role="status"
              aria-label="Muharrir yuklanmoqda"
            >
              <div className="skel h-4 w-full" />
              <div className="skel h-4 w-11/12" />
              <div className="skel h-4 w-3/5" />
            </div>
          )}
        </div>
        {mode === "source" && (
          <MarkdownEditor
            value={value}
            onChange={handleSourceChange}
            uploadPrefix={uploadPrefix}
            minHeight={minHeight}
            enableImageInsertion={enableImageInsertion}
          />
        )}
      </div>
    </div>
  );
}

function ToolbarSeparator() {
  return <span aria-hidden className="mx-0.5 h-5 w-px shrink-0 bg-line2" />;
}

/** Shared look for the header "Rasm yuklash" buttons (visual + source). */
function UploadButtonInner({ uploading }: { uploading: boolean }) {
  return (
    <>
      {uploading ? (
        <span className="spin" aria-hidden />
      ) : (
        <ImagePlus data-icon="inline-start" aria-hidden />
      )}
      <span className="hidden md:inline">
        {uploading ? "Yuklanmoqda…" : "Rasm"}
      </span>
    </>
  );
}

function UploadError({ error }: { error: string | null }) {
  if (!error) return null;
  return (
    <span
      role="alert"
      className="flex shrink-0 items-center gap-1 text-[12px] whitespace-nowrap text-err"
    >
      <AlertCircle className="size-3.5" aria-hidden />
      {error}
    </span>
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
  // The text as it is when the upload finishes, not when it started:
  // whatever was typed meanwhile must survive.
  const latest = useRef({ value, onChange });
  useEffect(() => {
    latest.current = { value, onChange };
  });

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
        const { value, onChange } = latest.current;
        const sep = value.length === 0 || value.endsWith("\n") ? "" : "\n";
        onChange(`${value}${sep}${snippet}\n`);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Yuklab bo'lmadi");
      } finally {
        setUploading(false);
        if (inputRef.current) inputRef.current.value = "";
      }
    },
    [uploadPrefix]
  );

  return (
    <div className="flex shrink-0 items-center gap-2">
      <input
        ref={inputRef}
        type="file"
        accept={IMAGE_ACCEPT}
        className="sr-only"
        aria-label="Rasm fayli"
        tabIndex={-1}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void onFile(f);
        }}
      />
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="h-11 min-w-11 md:h-8 md:min-w-8"
        disabled={uploading}
        title="Rasm yuklash"
        aria-label="Rasm yuklash"
        onClick={() => inputRef.current?.click()}
      >
        <UploadButtonInner uploading={uploading} />
      </Button>
      <UploadError error={error} />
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
}: {
  editor: Editor | null;
  uploadPrefix: string;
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
    <div className="flex shrink-0 items-center gap-2">
      <input
        ref={inputRef}
        type="file"
        accept={IMAGE_ACCEPT}
        className="sr-only"
        aria-label="Rasm fayli"
        tabIndex={-1}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void onFile(f);
        }}
      />
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="h-11 min-w-11 md:h-8 md:min-w-8"
        disabled={!editor || uploading}
        title="Rasm yuklash"
        aria-label="Rasm yuklash"
        onClick={() => inputRef.current?.click()}
      >
        <UploadButtonInner uploading={uploading} />
      </Button>
      <UploadError error={error} />
    </div>
  );
}
