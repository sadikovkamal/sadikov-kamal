"use client";

import { useState } from "react";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { RotateCw, X, ZoomIn, ZoomOut } from "lucide-react";
import { cn } from "@/lib/utils";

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

  if (!src) return <span className={cn("block rounded-[8px] border border-line bg-s2", thumbClass)} aria-hidden />;
  const btn = "btn g h-11 min-w-11 px-3 text-ink sm:h-9 sm:min-w-9";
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
      <DialogPrimitive.Trigger
        className="shrink-0 rounded-[8px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acc-ink"
        aria-label={`${alt} — kattalashtirish`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- private, auth-gated bytes */}
        <img
          src={src}
          alt={alt}
          className={cn("rounded-[8px] border border-line object-cover transition-colors hover:border-line2", thumbClass)}
        />
      </DialogPrimitive.Trigger>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Popup
          aria-label={alt}
          data-no-swipe
          className="fixed inset-0 z-[60] flex flex-col bg-bg/95 outline-none backdrop-blur-sm"
        >
          <div className="safe-t flex justify-center p-2 sm:p-3">
            <div role="toolbar" aria-label="Rasm boshqaruvi" className="pane popin flex items-center gap-1 p-1">
              <button type="button" className={btn} onClick={() => setZoom((z) => Math.max(1, z - 0.5))} aria-label="Kichiklashtirish">
                <ZoomOut aria-hidden />
              </button>
              <span className="mono tnum w-14 text-center text-[12.5px] text-ink2" aria-live="polite">
                {Math.round(zoom * 100)}%
              </span>
              <button type="button" className={btn} onClick={() => setZoom((z) => Math.min(4, z + 0.5))} aria-label="Kattalashtirish">
                <ZoomIn aria-hidden />
              </button>
              <span className="mx-1 h-5 w-px bg-line2" aria-hidden />
              <button type="button" className={btn} onClick={() => setTurn((t) => (t + 90) % 360)} aria-label="Burish">
                <RotateCw aria-hidden />
                <span className="hidden sm:inline">Burish</span>
              </button>
              <DialogPrimitive.Close className={btn} aria-label="Yopish">
                <X aria-hidden />
                <span className="hidden sm:inline">Yopish</span>
              </DialogPrimitive.Close>
            </div>
          </div>
          <div className="safe-b flex-1 overflow-auto" onClick={(e) => e.target === e.currentTarget && setOpen(false)}>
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
