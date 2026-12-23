"use client";

import { useEffect, useRef, useState } from "react";
import type { DocLevel, Place } from "@/lib/courses/doc";
import { useStore } from "./store";

interface Drag {
  level: DocLevel;
  id: string;
}
interface Drop {
  parentId: string;
  after: Place;
  top: number;
  left: number;
  width: number;
}

const own = (list: Element, level: DocLevel) =>
  [...list.children].filter((el): el is HTMLElement => el instanceof HTMLElement && el.dataset.level === level);

/** The gap nearest to the pointer among all lists the dragged block may join. */
function findDrop(root: HTMLElement, { level, id }: Drag, y: number): Drop | null {
  const box = root.getBoundingClientRect();
  let best: (Drop & { away: number }) | null = null;
  for (const list of root.querySelectorAll<HTMLElement>(`[data-list="${level}"]`)) {
    const rect = list.getBoundingClientRect();
    const blocks = own(list, level).filter((el) => el.dataset.node !== id);
    const gaps: { after: Place; y: number }[] = [
      { after: "start", y: blocks[0]?.getBoundingClientRect().top ?? rect.top },
      ...blocks.map((el) => ({ after: el.dataset.node!, y: el.getBoundingClientRect().bottom })),
    ];
    for (const gap of gaps) {
      const away = Math.abs(gap.y - y);
      if (best && best.away <= away) continue;
      best = {
        parentId: list.dataset.parent!,
        after: gap.after,
        top: gap.y - box.top,
        left: rect.left - box.left,
        width: rect.width,
        away,
      };
    }
  }
  return best;
}

/** Drag a block by its handle; a line shows where it will land. */
export function DragArea({ children, className }: { children: React.ReactNode; className?: string }) {
  const store = useStore();
  const root = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [drop, setDrop] = useState<Drop | null>(null);

  useEffect(() => {
    const start = (e: Event) => setDrag((e as CustomEvent<Drag>).detail);
    const end = () => {
      setDrag(null);
      setDrop(null);
    };
    window.addEventListener("doc-drag", start);
    window.addEventListener("dragend", end);
    return () => {
      window.removeEventListener("doc-drag", start);
      window.removeEventListener("dragend", end);
    };
  }, []);

  return (
    <div
      ref={root}
      className={className}
      // Capture: the text editor under the pointer must not take the block for text.
      onDragOverCapture={(e) => {
        if (!drag) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = "move";
        setDrop(findDrop(root.current!, drag, e.clientY));
      }}
      onDropCapture={(e) => {
        if (!drag) return;
        e.preventDefault();
        e.stopPropagation();
        if (drop) store.move(drag.level, drag.id, drop.parentId, drop.after);
        setDrag(null);
        setDrop(null);
      }}
    >
      {children}
      {drop && (
        <div
          aria-hidden
          className="pointer-events-none absolute z-20 h-[3px] -translate-y-1/2 rounded-full bg-acc"
          style={{ top: drop.top, left: drop.left, width: drop.width }}
        />
      )}
    </div>
  );
}
