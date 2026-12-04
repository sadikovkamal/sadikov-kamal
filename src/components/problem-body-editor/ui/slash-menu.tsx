"use client";

/**
 * The "/" command menu.
 *
 * Opens when the text right before the caret is `/query` at the start of a
 * block or after a space. Arrow keys move, Enter/Tab run, Escape closes —
 * the keys are routed here through the BlockKeys extension so the document
 * never sees them while the menu is open.
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Editor } from "@tiptap/react";
import { cn } from "@/lib/utils";
import { blockKeysStorage } from "../schema/block-keys";
import { rankCommands, type BlockCommand } from "./commands";

interface SlashState {
  query: string;
  from: number;
  to: number;
  left: number;
  top: number;
  bottom: number;
}

const SLASH_RE = /(?:^|\s)\/([^\s/]{0,24})$/u;

function readSlash(editor: Editor): SlashState | null {
  const { state, view } = editor;
  const { selection } = state;
  if (!selection.empty || !editor.isFocused) return null;
  const $from = selection.$from;
  if ($from.parent.type.spec.code || !$from.parent.isTextblock) return null;
  const before = $from.parent.textBetween(
    Math.max(0, $from.parentOffset - 40),
    $from.parentOffset,
    undefined,
    "￼"
  );
  const m = SLASH_RE.exec(before);
  if (!m) return null;
  const query = m[1] ?? "";
  const from = $from.pos - query.length - 1;
  const coords = view.coordsAtPos(from);
  return { query, from, to: $from.pos, left: coords.left, top: coords.top, bottom: coords.bottom };
}

export function SlashMenu({
  editor,
  commands,
}: {
  editor: Editor;
  commands: BlockCommand[];
}) {
  const [menu, setMenu] = useState<{ slash: SlashState | null; active: number }>({
    slash: null,
    active: 0,
  });
  const { slash, active } = menu;
  const setActive = (i: number) => setMenu((m) => ({ ...m, active: i }));
  const close = () => setMenu({ slash: null, active: 0 });
  // Esc closes the menu until the caret leaves that slash.
  const dismissedAt = useRef<number | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const update = () => {
      let next = readSlash(editor);
      if (!next) dismissedAt.current = null;
      else if (dismissedAt.current === next.from) next = null;
      setMenu((prev) => ({
        slash: next,
        active: next && prev.slash?.query === next.query ? prev.active : 0,
      }));
    };
    editor.on("transaction", update);
    editor.on("blur", update);
    return () => {
      editor.off("transaction", update);
      editor.off("blur", update);
    };
  }, [editor]);

  const items = useMemo(
    () => (slash ? rankCommands(commands, slash.query) : []),
    [commands, slash]
  );

  const runItem = (cmd: BlockCommand | undefined) => {
    if (!cmd || !slash) return;
    editor.chain().focus().deleteRange({ from: slash.from, to: slash.to }).run();
    close();
    cmd.run(editor);
  };

  // Route keys from the document to the menu while it is open.
  const stateRef = useRef({ items, active, slash, runItem });
  useLayoutEffect(() => {
    stateRef.current = { items, active, slash, runItem };
  });
  useEffect(() => {
    const storage = blockKeysStorage(editor);
    if (!slash) {
      storage.menuKeys = null;
      return;
    }
    storage.menuKeys = (event) => {
      const { items: list, active: idx, slash: s, runItem: run } = stateRef.current;
      if (!s) return false;
      if (event.key === "Escape") {
        dismissedAt.current = s.from;
        close();
        return true;
      }
      if (list.length === 0) return false;
      if (event.key === "ArrowDown") {
        setActive((idx + 1) % list.length);
        return true;
      }
      if (event.key === "ArrowUp") {
        setActive((idx - 1 + list.length) % list.length);
        return true;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        run(list[idx]);
        return true;
      }
      return false;
    };
    return () => {
      storage.menuKeys = null;
    };
  }, [editor, slash]);

  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${active}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [active]);

  if (!slash || typeof document === "undefined") return null;

  // Flip above the caret when there is no room below.
  const spaceBelow = window.innerHeight - slash.bottom;
  const placeAbove = spaceBelow < 320 && slash.top > spaceBelow;
  const style: React.CSSProperties = {
    left: Math.min(slash.left, window.innerWidth - 336),
    ...(placeAbove ? { bottom: window.innerHeight - slash.top + 6 } : { top: slash.bottom + 6 }),
  };

  let lastGroup = "";
  return createPortal(
    <div
      ref={listRef}
      role="listbox"
      aria-label="Blok qo'shish"
      className="animate-fade fixed z-[80] max-h-[320px] w-[320px] overflow-y-auto rounded-xl bg-popover p-1.5 text-popover-foreground shadow-[0_24px_48px_-18px_rgb(22_27_46/0.4)] ring-1 ring-foreground/10"
      style={style}
      onMouseDown={(e) => e.preventDefault()}
    >
      {items.length === 0 ? (
        <p className="px-3 py-2.5 text-sm text-muted-foreground">
          “{slash.query}” bo&apos;yicha blok topilmadi
        </p>
      ) : (
        items.map((cmd, i) => {
          const showGroup = cmd.group !== lastGroup;
          lastGroup = cmd.group;
          return (
            <div key={cmd.id}>
              {showGroup && (
                <p className="px-2 pt-2 pb-1 font-mono text-[10.5px] tracking-[0.12em] text-muted-foreground uppercase">
                  {cmd.group}
                </p>
              )}
              <button
                type="button"
                role="option"
                aria-selected={i === active}
                data-index={i}
                onMouseEnter={() => setActive(i)}
                onClick={() => runItem(cmd)}
                className={cn(
                  "flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm",
                  i === active ? "bg-accent-brand-soft" : "hover:bg-muted"
                )}
              >
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border bg-card font-display text-[15px] italic">
                  {cmd.glyph}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{cmd.label}</span>
                  {cmd.description && (
                    <span className="block truncate text-xs text-muted-foreground">{cmd.description}</span>
                  )}
                </span>
                {cmd.hint && <span className="font-mono text-[11px] text-muted-foreground">{cmd.hint}</span>}
              </button>
            </div>
          );
        })
      )}
      <p className="mt-1 flex justify-between border-t px-2 pt-2 pb-1 text-[11px] text-muted-foreground">
        <span>↑↓ tanlash · ↵ qo&apos;shish</span>
        <span>Esc yopish</span>
      </p>
    </div>,
    document.body
  );
}
