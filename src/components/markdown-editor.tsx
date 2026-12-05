"use client";

import { useCallback, useMemo } from "react";
import CodeMirror from "@uiw/react-codemirror";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { EditorView } from "@codemirror/view";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags } from "@lezer/highlight";
import { uploadImageAction } from "@/app/admin/_actions/upload-image";
import { toImageRef } from "@/lib/storage/image-ref";
import { imageSizeError } from "@/lib/storage/image-upload";

/**
 * Grafit theme for CodeMirror: every colour is a CSS variable, so the source
 * editor follows dark/light mode automatically (no separate dark theme).
 */
const grafitTheme = EditorView.theme({
  "&": {
    backgroundColor: "var(--g-bg)",
    color: "var(--g-ink)",
    fontSize: "inherit",
  },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": {
    fontFamily: "var(--font-mono)",
    lineHeight: "1.7",
  },
  ".cm-content": {
    caretColor: "var(--g-acc-ink)",
    padding: "16px 0",
  },
  ".cm-line": { padding: "0 16px" },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--g-acc-ink)" },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection":
    { backgroundColor: "var(--g-acc-soft)" },
  ".cm-gutters": {
    backgroundColor: "var(--g-s1)",
    color: "var(--g-ink3)",
    borderRight: "1px solid var(--g-line)",
  },
  ".cm-activeLine": { backgroundColor: "var(--g-s1)" },
  ".cm-activeLineGutter": { backgroundColor: "var(--g-s2)" },
  ".cm-matchingBracket, &.cm-focused .cm-matchingBracket": {
    backgroundColor: "var(--g-acc-soft)",
    outline: "none",
  },
  ".cm-placeholder": { color: "var(--g-ink3)" },
  ".cm-tooltip": {
    backgroundColor: "var(--g-s1)",
    border: "1px solid var(--g-line)",
    color: "var(--g-ink)",
  },
});

/** Markdown token colours (board 22 · Manba rejimi). */
const grafitHighlight = HighlightStyle.define([
  { tag: tags.heading, color: "var(--g-acc-ink)", fontWeight: "600" },
  { tag: tags.strong, color: "var(--g-ink)", fontWeight: "700" },
  { tag: tags.emphasis, fontStyle: "italic" },
  { tag: tags.strikethrough, textDecoration: "line-through" },
  { tag: [tags.link, tags.url], color: "var(--g-acc-ink)" },
  { tag: tags.monospace, color: "var(--g-warn)" },
  { tag: tags.quote, color: "var(--g-ink2)" },
  { tag: tags.list, color: "var(--g-acc-ink)" },
  { tag: [tags.processingInstruction, tags.meta, tags.contentSeparator], color: "var(--g-ink3)" },
  { tag: tags.comment, color: "var(--g-ink3)", fontStyle: "italic" },
]);

export interface MarkdownEditorProps {
  value: string;
  onChange: (value: string) => void;
  /** Logical folder for uploads, e.g. "problems/draft" or "problems/{id}". */
  uploadPrefix: string;
  minHeight?: string;
}

export function MarkdownEditor({
  value,
  onChange,
  uploadPrefix,
  minHeight = "500px",
}: MarkdownEditorProps) {
  const handleDrop = useCallback(
    async (event: DragEvent, view: EditorView): Promise<boolean> => {
      const files = Array.from(event.dataTransfer?.files ?? []).filter((f) =>
        f.type.startsWith("image/")
      );
      if (!files.length) return false;

      // We're handling this drop — prevent the browser from navigating
      // to the file when CodeMirror's default handler runs.
      event.preventDefault();

      for (const file of files) {
        // Reject oversize images before the server action — surface the
        // reason inline (mirrors the upload-error comment below).
        const sizeErr = imageSizeError(file);
        if (sizeErr) {
          const msg = `\n<!-- ${sizeErr} -->\n`;
          const pos = view.state.selection.main.head;
          view.dispatch({
            changes: { from: pos, insert: msg },
            selection: { anchor: pos + msg.length },
          });
          continue;
        }
        const formData = new FormData();
        formData.append("file", file);
        formData.append("prefix", uploadPrefix);
        const result = await uploadImageAction(formData);

        if ("success" in result && result.success && result.storageKey) {
          // Persist the portable `r2:<key>` ref, not an absolute URL, so the
          // body stays host-independent (see lib/storage/image-ref.ts).
          const insert = `\n![${file.name}](${toImageRef(result.storageKey)})\n`;
          const pos = view.state.selection.main.head;
          view.dispatch({
            changes: { from: pos, insert },
            selection: { anchor: pos + insert.length },
          });
        } else if ("error" in result && result.error) {
          // Surface upload errors right at the cursor as a comment so the
          // admin sees what went wrong without dropping out of the editor.
          const errMsg = `\n<!-- upload failed: ${result.error} -->\n`;
          const pos = view.state.selection.main.head;
          view.dispatch({
            changes: { from: pos, insert: errMsg },
            selection: { anchor: pos + errMsg.length },
          });
        }
      }
      return true;
    },
    [uploadPrefix]
  );

  // Memoize the extensions array so CodeMirror doesn't reconfigure its
  // EditorState on every keystroke. Without this, every parent re-render
  // hands CodeMirror a fresh extensions array — it tears down and rebuilds
  // its internal state machine, which is both slow and a large source of
  // memory churn (especially noticeable on Windows where the OS-level
  // thread pool / paging file are tight).
  const extensions = useMemo(
    () => [
      markdown({ base: markdownLanguage }),
      grafitTheme,
      syntaxHighlighting(grafitHighlight),
      EditorView.lineWrapping,
      EditorView.domEventHandlers({
        drop: (event, view) => {
          void handleDrop(event, view);
          return true;
        },
        dragover: (event) => {
          event.preventDefault();
          return false;
        },
      }),
    ],
    [handleDrop]
  );

  const basicSetup = useMemo(
    () => ({
      lineNumbers: false,
      foldGutter: false,
      highlightActiveLine: false,
    }),
    []
  );

  return (
    <CodeMirror
      value={value}
      onChange={onChange}
      extensions={extensions}
      basicSetup={basicSetup}
      height="auto"
      minHeight={minHeight}
      theme="none"
      // 16px on phones (no iOS focus zoom), 14px from md up.
      className="text-base md:text-sm"
    />
  );
}
