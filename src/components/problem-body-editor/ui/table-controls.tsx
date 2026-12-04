"use client";

import { useEditorState, type Editor } from "@tiptap/react";
import { Button } from "@/components/ui/button";

/** Row/column controls, shown in the header while the caret is in a table. */
export function TableControls({ editor }: { editor: Editor }) {
  const inTable = useEditorState({ editor, selector: ({ editor: e }) => e.isActive("table") });
  if (!inTable) return null;
  const run = (fn: (c: ReturnType<Editor["chain"]>) => ReturnType<Editor["chain"]>) =>
    fn(editor.chain().focus()).run();
  return (
    <div role="toolbar" aria-label="Jadval" className="animate-fade flex flex-wrap items-center gap-1">
      <span className="mx-1 h-5 w-px bg-foreground/10" aria-hidden />
      <Button type="button" variant="ghost" size="sm" onClick={() => run((c) => c.addRowAfter())}>
        + Qator
      </Button>
      <Button type="button" variant="ghost" size="sm" onClick={() => run((c) => c.addColumnAfter())}>
        + Ustun
      </Button>
      <Button type="button" variant="ghost" size="sm" onClick={() => run((c) => c.deleteRow())}>
        Qatorni o&apos;chirish
      </Button>
      <Button type="button" variant="ghost" size="sm" onClick={() => run((c) => c.deleteColumn())}>
        Ustunni o&apos;chirish
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="text-destructive"
        onClick={() => run((c) => c.deleteTable())}
      >
        Jadvalni o&apos;chirish
      </Button>
    </div>
  );
}
