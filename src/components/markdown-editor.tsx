"use client";

import { useCallback, useMemo, useState } from "react";
import CodeMirror from "@uiw/react-codemirror";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { EditorView } from "@codemirror/view";
import { uploadImageAction } from "@/app/admin/_actions/upload-image";
import { toImageRef } from "@/lib/storage/image-ref";
import { imageSizeError } from "@/lib/storage/image-upload";

export interface MarkdownEditorProps {
  value: string;
  onChange: (value: string) => void;
  /** Logical folder for uploads, e.g. "problems/draft" or "problems/{id}". */
  uploadPrefix: string;
  minHeight?: string;
  /** When false, dropped images are not uploaded (the form owns the image). */
  enableImageInsertion?: boolean;
}

export function MarkdownEditor({
  value,
  onChange,
  uploadPrefix,
  minHeight = "500px",
  enableImageInsertion = true,
}: MarkdownEditorProps) {
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  // Uploads the dropped images and inserts their markdown at the cursor.
  // Failures go to the status line below the editor — never into the
  // document, where they would be saved as part of the problem text.
  const uploadDropped = useCallback(
    async (files: File[], view: EditorView) => {
      setUploadError(null);
      setUploading(true);
      const errors: string[] = [];
      try {
        for (const file of files) {
          const sizeErr = imageSizeError(file);
          if (sizeErr) {
            errors.push(sizeErr);
            continue;
          }
          const formData = new FormData();
          formData.append("file", file);
          formData.append("prefix", uploadPrefix);
          try {
            const result = await uploadImageAction(formData);
            if ("success" in result && result.success && result.storageKey) {
              // Persist the portable `r2:<key>` ref, not an absolute URL, so
              // the body stays host-independent (lib/storage/image-ref.ts).
              const insert = `\n![${file.name}](${toImageRef(result.storageKey)})\n`;
              const pos = view.state.selection.main.head;
              view.dispatch({
                changes: { from: pos, insert },
                selection: { anchor: pos + insert.length },
              });
            } else {
              errors.push(
                ("error" in result && result.error) || "Yuklab bo'lmadi"
              );
            }
          } catch {
            errors.push("Yuklab bo'lmadi");
          }
        }
      } finally {
        setUploading(false);
        if (errors.length) setUploadError(errors.join(" "));
      }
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
      EditorView.lineWrapping,
      EditorView.domEventHandlers({
        drop: (event, view) => {
          // Not ours unless image files are being dropped and this editor
          // owns image insertion — text drag-moves stay with CodeMirror.
          if (!enableImageInsertion) return false;
          const files = Array.from(event.dataTransfer?.files ?? []).filter(
            (f) => f.type.startsWith("image/")
          );
          if (!files.length) return false;
          // Keep the browser from navigating to the dropped file.
          event.preventDefault();
          void uploadDropped(files, view);
          return true;
        },
      }),
    ],
    [uploadDropped, enableImageInsertion]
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
    <>
      <CodeMirror
        value={value}
        onChange={onChange}
        extensions={extensions}
        basicSetup={basicSetup}
        height="auto"
        minHeight={minHeight}
        style={{ fontSize: "14px" }}
        aria-label="Masala matni (manba)"
      />
      {(uploading || uploadError) && (
        <p
          role={uploadError ? "alert" : "status"}
          className={
            uploadError
              ? "border-t px-4 py-2 text-xs text-destructive bg-destructive/5"
              : "border-t px-4 py-2 text-xs text-muted-foreground"
          }
        >
          {uploadError ?? "Rasm yuklanmoqda…"}
        </p>
      )}
    </>
  );
}
