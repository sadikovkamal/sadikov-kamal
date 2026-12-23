"use client";

import { createContext, useContext, useLayoutEffect, useRef, useState } from "react";
import { GripVertical, Plus } from "lucide-react";
import type { ConfirmOptions } from "@/components/confirm-dialog";
import { MenuRow } from "@/components/rich-editor/slash-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { DocLevel, Place } from "@/lib/courses/doc";
import { cn } from "@/lib/utils";
import { BLOCKS, insertBlock } from "./block-items";
import { leave, useStore } from "./store";

export interface Taxonomy {
  topics: { id: string; code: string; name: string; leaf: boolean }[];
  ages: { id: string; code: string; name: string }[];
  sources: { id: string; name: string; leaf: boolean }[];
}

interface Env {
  courseId: string;
  r2Base: string;
  taxonomy: Taxonomy;
  confirm: (o: ConfirmOptions) => Promise<boolean>;
}
export const EnvContext = createContext<Env | null>(null);
export const useEnv = () => useContext(EnvContext)!;

/** Up / down between the rows of an open menu. */
function rowKeys(e: React.KeyboardEvent<HTMLElement>) {
  const by = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
  if (!by || e.target instanceof HTMLInputElement) return;
  const rows = [...e.currentTarget.querySelectorAll("button")];
  rows[(rows.indexOf(document.activeElement as HTMLButtonElement) + by + rows.length) % rows.length]?.focus();
  e.preventDefault();
}

/** "+": the page's blocks, put at a place. */
export function AddButton({
  pointId,
  after,
  children,
  className,
  label = "Blok qo'shish",
}: {
  pointId: string;
  after: Place;
  children?: React.ReactNode;
  className?: string;
  label?: string;
}) {
  const store = useStore();
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-label={children ? undefined : label}
        title={label}
        className={className ?? "flex size-6 items-center justify-center rounded-[5px] text-ink3 hover:bg-s3 hover:text-ink"}
      >
        <Plus className="size-4" aria-hidden />
        {children}
      </PopoverTrigger>
      {/* The new block takes the focus, not this button. */}
      <PopoverContent align="start" finalFocus={false} onKeyDown={rowKeys} className="w-[272px] gap-0 p-1.5">
        {BLOCKS.map((item) => (
          <MenuRow
            key={item.id}
            item={item}
            onClick={() => {
              setOpen(false);
              insertBlock(store, item.id, pointId, after);
            }}
          />
        ))}
      </PopoverContent>
    </Popover>
  );
}

/** The dots beside a block: drag to move, click for its menu. */
export function Handle({
  level,
  id,
  name,
  children,
}: {
  level: DocLevel;
  id: string;
  /** For screen readers: what the menu is about. */
  name: string;
  children: (close: () => void) => React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-label={`${name}: menyu`}
        title="Bosing — menyu, suring — ko'chirish"
        draggable
        onDragStart={(e) => {
          setOpen(false);
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", "");
          const block = e.currentTarget.closest(`[data-node="${id}"]`);
          if (block) e.dataTransfer.setDragImage(block, 0, 0);
          window.dispatchEvent(new CustomEvent("doc-drag", { detail: { level, id } }));
        }}
        className="flex size-6 cursor-grab items-center justify-center rounded-[5px] text-ink3 hover:bg-s3 hover:text-ink active:cursor-grabbing data-popup-open:bg-s3 data-popup-open:text-ink max-md:size-10"
      >
        <GripVertical className="size-4" aria-hidden />
      </PopoverTrigger>
      <PopoverContent align="start" finalFocus={false} onKeyDown={rowKeys} className="w-[264px] gap-0 p-1.5">
        {children(() => setOpen(false))}
      </PopoverContent>
    </Popover>
  );
}

/**
 * Where a block's "+" and handle sit: in the left margin on hover, or on
 * the block's right edge on phones, where there is neither.
 */
export function Gutter({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <div
      className={cn(
        "absolute z-10 flex items-center transition-opacity max-md:-right-2.5 md:right-full md:pr-1.5",
        "md:opacity-0 md:group-hover/row:opacity-100 md:group-focus-within/row:opacity-100 md:has-data-popup-open:opacity-100",
        className
      )}
    >
      {children}
    </div>
  );
}

/**
 * A heading of the page: plain text until clicked, saved while typing.
 * Enter goes on to what comes next, arrows move between blocks.
 */
export function Title({
  id,
  value,
  placeholder,
  label,
  onChange,
  onEnter,
  onEmptyBackspace,
  className,
  stop = true,
}: {
  id: string;
  value: string;
  placeholder: string;
  label: string;
  onChange: (v: string) => void;
  onEnter: () => void;
  onEmptyBackspace?: () => void;
  className?: string;
  /** Part of the arrow-key path through the page. */
  stop?: boolean;
}) {
  const store = useStore();
  const ref = useRef<HTMLTextAreaElement>(null);
  // Browsers without `field-sizing` need the height set by hand.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || CSS.supports("field-sizing", "content")) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);
  return (
    <textarea
      ref={ref}
      id={`t-${id}`}
      data-stop={stop ? id : undefined}
      rows={1}
      maxLength={stop ? 200 : 1000}
      aria-label={label}
      placeholder={placeholder}
      value={value}
      spellCheck={false}
      onFocus={() => store.edit(null)}
      onChange={(e) => onChange(e.target.value.replace(/\s*\n\s*/g, " "))}
      onKeyDown={(e) => {
        const el = e.currentTarget;
        const at = el.selectionStart === el.selectionEnd ? el.selectionStart : -1;
        if (e.key === "Enter" && !e.nativeEvent.isComposing) onEnter();
        else if (e.key === "Backspace" && value === "" && onEmptyBackspace) onEmptyBackspace();
        else if (e.key === "ArrowUp" && at === 0) leave(store, id, -1);
        else if (e.key === "ArrowDown" && at === value.length) leave(store, id, 1);
        else return;
        e.preventDefault();
      }}
      className={cn(
        "field-sizing-content block w-full resize-none overflow-hidden border-0 bg-transparent p-0 text-ink outline-none placeholder:text-ink3 placeholder:opacity-60",
        className
      )}
    />
  );
}
