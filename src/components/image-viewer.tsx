"use client";

import { useState } from "react";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";

/**
 * Thumbnail that opens a full-screen viewer with zoom and rotate (CSS
 * transform only). Built on the dialog primitive, which moves focus in,
 * traps it, restores it on close, locks page scroll, and keeps Escape
 * from also closing a dialog the viewer was opened from. Light enough
 * for the Mini App to use too.
 */
export function ImageViewer({ src, alt, thumbClass = "size-24" }: { src: string | null; alt: string; thumbClass?: string }) {
  const [open, setOpen] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [turn, setTurn] = useState(0);

  if (!src) return <span className={`block rounded-lg bg-muted ${thumbClass}`} aria-hidden />;
  const btn =
    "rounded-md bg-white/15 px-3 py-1.5 text-sm text-white hover:bg-white/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white";
  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        // Each opening starts from the plain view.
        if (next) {
          setZoom(1);
          setTurn(0);
        }
      }}
    >
      <DialogPrimitive.Trigger className="shrink-0 rounded-lg" aria-label={`${alt} — kattalashtirish`}>
        {/* eslint-disable-next-line @next/next/no-img-element -- private, auth-gated bytes */}
        <img src={src} alt={alt} className={`rounded-lg object-cover ring-1 ring-foreground/10 ${thumbClass}`} />
      </DialogPrimitive.Trigger>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Popup
          aria-label={alt}
          data-no-swipe
          className="fixed inset-0 z-[60] flex flex-col bg-black/90 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] outline-none"
        >
          <div className="flex flex-wrap items-center justify-center gap-2 p-2">
            <button type="button" className={btn} onClick={() => setZoom((z) => Math.max(1, z - 0.5))} aria-label="Kichiklashtirish">−</button>
            <span className="w-12 text-center text-sm tabular-nums text-white" aria-live="polite">{Math.round(zoom * 100)}%</span>
            <button type="button" className={btn} onClick={() => setZoom((z) => Math.min(4, z + 0.5))} aria-label="Kattalashtirish">+</button>
            <button type="button" className={btn} onClick={() => setTurn((t) => (t + 90) % 360)}>Burish ↻</button>
            <DialogPrimitive.Close className={btn}>Yopish</DialogPrimitive.Close>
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
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
