"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export interface SlashItem {
  id: string;
  label: string;
  icon: LucideIcon;
  /** Extra words the search finds it by. */
  words: string;
  /** Shortcut or note on the right. */
  hint?: string;
}

const plain = (s: string) => s.toLowerCase().replace(/['’‘ʻ`]/g, "");

/** Items for what was typed after "/": every word of theirs may start with it. */
export function matchItems<T extends SlashItem>(items: readonly T[], query: string): T[] {
  const q = plain(query);
  return items.filter((i) => ` ${plain(i.label)} ${plain(i.words)}`.includes(` ${q}`));
}

export function MenuRow({
  item,
  active = false,
  ...props
}: { item: SlashItem; active?: boolean } & React.ComponentProps<"button">) {
  const Icon = item.icon;
  return (
    <button
      type="button"
      {...props}
      className={cn(
        "flex min-h-9 w-full items-center gap-2.5 rounded-[7px] px-2 text-left text-[13.5px] text-ink outline-none hover:bg-s3 focus-visible:bg-s3 max-md:min-h-11",
        active && "bg-s3"
      )}
    >
      <Icon className="size-4 shrink-0 text-ink3" aria-hidden />
      <span className="min-w-0 flex-1 truncate">{item.label}</span>
      {item.hint && <span className="mono shrink-0 text-[11px] text-ink3">{item.hint}</span>}
    </button>
  );
}

const WIDTH = 272;
const HEIGHT = 340;
const never = () => () => {};

/** The menu under a typed "/". Keys are handled by the editor, which keeps the focus. */
export function SlashMenu({
  items,
  active,
  at,
  onHover,
  onPick,
}: {
  items: SlashItem[];
  active: number;
  at: { x: number; y: number; bottom: number };
  onHover: (i: number) => void;
  onPick: (item: SlashItem) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [active]);
  const client = useSyncExternalStore(never, () => true, () => false);
  if (!client) return null;
  const height = Math.min(HEIGHT, items.length * 44 + 14);
  const above = at.bottom + height > window.innerHeight && at.y > window.innerHeight - at.bottom;
  return createPortal(
    <div
      ref={list}
      role="listbox"
      aria-label="Blok qo'shish"
      className="pane popin fixed z-50 flex flex-col overflow-y-auto p-1.5"
      style={{
        width: WIDTH,
        maxHeight: Math.min(HEIGHT, (above ? at.y : window.innerHeight - at.bottom) - 14),
        left: Math.max(8, Math.min(at.x, window.innerWidth - WIDTH - 8)),
        ...(above ? { bottom: window.innerHeight - at.y + 6 } : { top: at.bottom + 6 }),
      }}
    >
      {items.map((item, i) => (
        <MenuRow
          key={item.id}
          item={item}
          role="option"
          aria-selected={i === active}
          active={i === active}
          tabIndex={-1}
          onMouseDown={(e) => e.preventDefault()}
          onMouseMove={() => i !== active && onHover(i)}
          onClick={() => onPick(item)}
        />
      ))}
    </div>,
    document.body
  );
}
