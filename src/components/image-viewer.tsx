"use client";

import { useEffect, useState } from "react";

/**
 * Thumbnail that opens a full-screen viewer with zoom and rotate (CSS
 * transform only). No dependencies, so the Mini App can use it too.
 */
export function ImageViewer({ src, alt, thumbClass = "size-24" }: { src: string | null; alt: string; thumbClass?: string }) {
  const [open, setOpen] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [turn, setTurn] = useState(0);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!src) return <span className={`skeleton block rounded-xl ${thumbClass}`} aria-hidden />;
  const btn = "inline-flex h-10 min-w-10 items-center justify-center rounded-xl bg-white/12 px-3 text-sm text-white transition-colors hover:bg-white/25";
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="block shrink-0 rounded-xl transition-transform active:scale-[0.98]" aria-label={`${alt} — kattalashtirish`}>
        {/* eslint-disable-next-line @next/next/no-img-element -- private, auth-gated bytes */}
        <img src={src} alt={alt} className={`rounded-xl object-cover ring-1 ring-foreground/10 ${thumbClass}`} />
      </button>
      {open && (
        <div role="dialog" aria-modal="true" aria-label={alt} data-no-swipe className="animate-fade fixed inset-0 z-50 flex flex-col bg-[#0b0e18]/95 backdrop-blur-sm">
          <div className="flex flex-wrap items-center justify-center gap-2 p-2">
            <button type="button" className={btn} onClick={() => setZoom((z) => Math.max(1, z - 0.5))} aria-label="Kichiklashtirish">−</button>
            <span className="w-12 text-center text-sm tabular-nums text-white">{Math.round(zoom * 100)}%</span>
            <button type="button" className={btn} onClick={() => setZoom((z) => Math.min(4, z + 0.5))} aria-label="Kattalashtirish">+</button>
            <button type="button" className={btn} onClick={() => setTurn((t) => (t + 90) % 360)}>Burish ↻</button>
            <button type="button" className={btn} onClick={() => setOpen(false)}>Yopish</button>
          </div>
          <div className="flex-1 overflow-auto" onClick={(e) => e.target === e.currentTarget && setOpen(false)}>
            {/* eslint-disable-next-line @next/next/no-img-element -- private, auth-gated bytes */}
            <img
              src={src}
              alt={alt}
              className="m-auto block transition-transform"
              // Zoom by width (keeps the scroll area right); rotate by transform.
              style={
                zoom === 1
                  ? { maxWidth: "100%", maxHeight: "100%", transform: `rotate(${turn}deg)` }
                  : { width: `${zoom * 100}%`, maxWidth: "none", transform: `rotate(${turn}deg)` }
              }
            />
          </div>
        </div>
      )}
    </>
  );
}
