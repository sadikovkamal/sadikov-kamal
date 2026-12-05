"use client";

/**
 * SourceToggle — the header segmented control that flips the editor between
 * the WYSIWYG surface ("Vizual") and the raw-markdown view ("Markdown").
 *
 * Two toggle buttons sharing one logical value. Each button is a real
 * `aria-pressed` toggle, keyboard reachable (native <button>), so the control
 * is fully accessible. The owning component (`index.tsx`) keeps the mode state
 * and decides — via the guarded sync — whether a requested switch is allowed.
 */

import { Code2, Eye } from "lucide-react";

export type EditorMode = "visual" | "source";

export interface SourceToggleProps {
  mode: EditorMode;
  onChange: (mode: EditorMode) => void;
}

export function SourceToggle({ mode, onChange }: SourceToggleProps) {
  const item =
    "max-md:h-10 max-md:px-2.5 focus-visible:outline-2 focus-visible:outline-acc-ink [&_svg]:size-3.5";
  return (
    <div role="group" aria-label="Tahrir rejimi" className="seg p-[2px]">
      <button
        type="button"
        aria-pressed={mode === "visual"}
        data-active={mode === "visual"}
        onClick={() => onChange("visual")}
        title="Vizual ko'rinish"
        aria-label="Vizual ko'rinish"
        className={item}
      >
        <Eye aria-hidden />
        <span className="hidden sm:inline">Vizual</span>
      </button>
      <button
        type="button"
        aria-pressed={mode === "source"}
        data-active={mode === "source"}
        onClick={() => onChange("source")}
        title="Manba (Markdown)"
        aria-label="Manba (Markdown)"
        className={item}
      >
        <Code2 aria-hidden />
        <span className="hidden sm:inline">Markdown</span>
      </button>
    </div>
  );
}
