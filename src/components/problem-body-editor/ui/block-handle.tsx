"use client";

/**
 * Notion-style gutter controls for the top-level block under the pointer:
 *   "+"   inserts an empty block below and opens the "/" menu in it;
 *   "⋮⋮"  drags the block (native ProseMirror move) or, on click, opens the
 *         block menu: turn into, duplicate, move up/down, delete.
 *
 * The handle is positioned inside the editor's own scroll container, so it
 * scrolls with the text. It hides on touch devices (no hover), where the
 * mobile toolbar covers the same actions.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { Editor } from "@tiptap/react";
import type { EditorView } from "@tiptap/pm/view";
import type { Slice } from "@tiptap/pm/model";
import { NodeSelection, TextSelection } from "@tiptap/pm/state";
import { ArrowDown, ArrowUp, Copy, GripVertical, Plus, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { moveBlock } from "../schema/block-keys";
import { TURN_INTO } from "./commands";

interface Hover {
  pos: number; // start of the top-level block
  top: number; // px, relative to the container
  height: number;
}

export function BlockHandle({
  editor,
  container,
}: {
  editor: Editor;
  container: HTMLElement | null;
}) {
  const [hover, setHover] = useState<Hover | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [turnOpen, setTurnOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const frozen = menuOpen; // keep the handle on its block while the menu is open

  const locate = useCallback(
    (clientY: number): Hover | null => {
      if (!container) return null;
      const view = editor.view;
      const box = view.dom.getBoundingClientRect();
      const found = view.posAtCoords({ left: box.left + box.width / 2, top: clientY });
      if (!found) return null;
      const doc = view.state.doc;
      const $pos = doc.resolve(Math.min(found.inside >= 0 ? found.inside : found.pos, doc.content.size));
      const index = Math.min($pos.index(0), doc.childCount - 1);
      if (index < 0) return null;
      let start = 0;
      for (let i = 0; i < index; i++) start += doc.child(i).nodeSize;
      const dom = view.nodeDOM(start);
      if (!(dom instanceof HTMLElement)) return null;
      const r = dom.getBoundingClientRect();
      const c = container.getBoundingClientRect();
      return { pos: start, top: r.top - c.top + container.scrollTop, height: r.height };
    },
    [editor, container]
  );

  useEffect(() => {
    if (!container) return;
    const onMove = (e: MouseEvent) => {
      if (frozen || !editor.isEditable) return;
      setHover(locate(e.clientY));
    };
    const onLeave = (e: MouseEvent) => {
      if (frozen) return;
      if (e.relatedTarget instanceof Node && container.contains(e.relatedTarget)) return;
      setHover(null);
    };
    container.addEventListener("mousemove", onMove);
    container.addEventListener("mouseleave", onLeave);
    return () => {
      container.removeEventListener("mousemove", onMove);
      container.removeEventListener("mouseleave", onLeave);
    };
  }, [container, editor, frozen, locate]);

  // Close the menu on outside click / Escape.
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current?.contains(e.target as Node)) return;
      setMenuOpen(false);
      setTurnOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenuOpen(false);
        setTurnOpen(false);
        editor.commands.focus();
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen, editor]);

  if (!hover || !editor.isEditable) return null;

  const node = editor.state.doc.nodeAt(hover.pos);
  if (!node) return null;

  const closeMenu = () => {
    setMenuOpen(false);
    setTurnOpen(false);
  };

  const caretInto = () => {
    const { state, view } = editor;
    const inside = Math.min(hover.pos + 1, state.doc.content.size);
    view.dispatch(state.tr.setSelection(TextSelection.near(state.doc.resolve(inside))));
  };

  const addBelow = () => {
    const at = hover.pos + node.nodeSize;
    editor
      .chain()
      .insertContentAt(at, { type: "paragraph", content: [{ type: "text", text: "/" }] })
      .setTextSelection(at + 2)
      .focus()
      .run();
  };

  const duplicate = () => {
    editor.chain().insertContentAt(hover.pos + node.nodeSize, node.toJSON()).focus().run();
    closeMenu();
  };

  const remove = () => {
    editor
      .chain()
      .deleteRange({ from: hover.pos, to: hover.pos + node.nodeSize })
      .focus()
      .run();
    closeMenu();
    setHover(null);
  };

  const move = (dir: -1 | 1) => {
    moveBlock(editor, dir, hover.pos + 1);
    closeMenu();
    setHover(null);
  };

  const onDragStart = (e: React.DragEvent) => {
    const { view, state } = editor;
    const sel = NodeSelection.create(state.doc, hover.pos);
    view.dispatch(state.tr.setSelection(sel));
    startBlockDrag(view, sel.content());
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", node.textContent);
    const dom = view.nodeDOM(hover.pos);
    if (dom instanceof HTMLElement) e.dataTransfer.setDragImage(dom, 0, 0);
  };

  const lineTop = hover.top + Math.min(hover.height / 2, 14) - 12;

  return (
    <div
      className="pointer-events-none absolute left-0 z-10 hidden w-12 justify-end pr-1 [@media(hover:hover)]:flex"
      style={{ top: lineTop }}
    >
      <div className="pointer-events-auto flex items-center gap-0.5 text-muted-foreground">
        <button
          type="button"
          aria-label="Pastga blok qo'shish"
          title="Pastga blok qo'shish"
          onClick={addBelow}
          className="flex size-6 items-center justify-center rounded-md hover:bg-muted hover:text-foreground"
        >
          <Plus className="size-4" />
        </button>
        <div className="relative" ref={menuRef}>
          <button
            type="button"
            draggable
            onDragStart={onDragStart}
            onDragEnd={() => setHover(null)}
            aria-label="Blokni sudrash yoki menyu"
            title="Sudrang yoki bosing"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={() => {
              caretInto();
              setMenuOpen((o) => !o);
            }}
            className={cn(
              "flex h-6 w-5 cursor-grab items-center justify-center rounded-md hover:bg-muted hover:text-foreground active:cursor-grabbing",
              menuOpen && "bg-muted text-foreground"
            )}
          >
            <GripVertical className="size-4" />
          </button>
          {menuOpen && (
            <div
              role="menu"
              aria-label="Blok amallari"
              className="animate-fade absolute top-7 left-0 z-20 w-56 rounded-xl bg-popover p-1 text-sm text-popover-foreground shadow-[0_20px_40px_-16px_rgb(22_27_46/0.4)] ring-1 ring-foreground/10"
            >
              {node.isTextblock || node.type.name.endsWith("List") || node.type.name === "blockquote" ? (
                <div className="relative">
                  <MenuItem onClick={() => setTurnOpen((o) => !o)} hint="›">
                    Turini o&apos;zgartirish
                  </MenuItem>
                  {turnOpen && (
                    <div className="mb-1 border-b pb-1">
                      {TURN_INTO.map((cmd) => (
                        <MenuItem
                          key={cmd.id}
                          onClick={() => {
                            caretInto();
                            cmd.run(editor);
                            closeMenu();
                          }}
                        >
                          <span className="w-6 text-center font-display italic text-muted-foreground">{cmd.glyph}</span>
                          {cmd.label}
                        </MenuItem>
                      ))}
                    </div>
                  )}
                </div>
              ) : null}
              <MenuItem onClick={duplicate} icon={<Copy className="size-4" />}>
                Nusxa olish
              </MenuItem>
              <MenuItem onClick={() => move(-1)} icon={<ArrowUp className="size-4" />} hint="⌥↑">
                Yuqoriga
              </MenuItem>
              <MenuItem onClick={() => move(1)} icon={<ArrowDown className="size-4" />} hint="⌥↓">
                Pastga
              </MenuItem>
              <div className="my-1 h-px bg-border" />
              <MenuItem onClick={remove} icon={<Trash2 className="size-4" />} danger>
                O&apos;chirish
              </MenuItem>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** ProseMirror moves the selected node on drop when `dragging.move` is set. */
function startBlockDrag(view: EditorView, slice: Slice) {
  Reflect.set(view, "dragging", { slice, move: true });
}

function MenuItem({
  children,
  onClick,
  icon,
  hint,
  danger,
}: {
  children: React.ReactNode;
  onClick: () => void;
  icon?: React.ReactNode;
  hint?: string;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-muted",
        danger && "text-destructive"
      )}
    >
      {icon}
      {children}
      {hint && <span className="ml-auto font-mono text-[11px] text-muted-foreground">{hint}</span>}
    </button>
  );
}
