"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, Menu, X } from "lucide-react";

export interface LandingLink {
  href: string;
  label: string;
}

/**
 * Landing mobile/tablet menu (<1024px): a real disclosure button that opens a
 * full-width sheet under the sticky header. Closes on link tap, Escape
 * and when the viewport grows past the lg breakpoint.
 */
export function LandingMenu({
  links,
  botUrl,
}: {
  links: LandingLink[];
  botUrl: string | null;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const mq = window.matchMedia("(min-width: 1024px)");
    const onMq = () => {
      if (mq.matches) setOpen(false);
    };
    const onDown = (e: PointerEvent) => {
      if (root.current && !root.current.contains(e.target as Node))
        setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    mq.addEventListener("change", onMq);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
      mq.removeEventListener("change", onMq);
    };
  }, [open]);

  const close = () => setOpen(false);

  return (
    <div ref={root} className="lg:hidden">
      <button
        type="button"
        className="btn g ic max-md:size-11"
        aria-expanded={open}
        aria-controls={id}
        aria-label={open ? "Menyuni yopish" : "Menyuni ochish"}
        onClick={() => setOpen((v) => !v)}
      >
        {open ? <X aria-hidden /> : <Menu aria-hidden />}
      </button>

      {open && (
        <nav
          id={id}
          aria-label="Bo'limlar"
          className="popin absolute inset-x-0 top-full z-10 max-h-[calc(100dvh-60px)] overflow-y-auto border-b border-line bg-bg px-4 pt-2 pb-4 shadow-[var(--g-pop)]"
        >
          <ul className="flex flex-col">
            {links.map((l) => (
              <li key={l.href}>
                <a
                  href={l.href}
                  onClick={close}
                  className="flex h-12 items-center border-b border-line text-[15px] text-ink2 hover:text-ink"
                >
                  {l.label}
                </a>
              </li>
            ))}
          </ul>
          <div className="mt-4 flex flex-col gap-2">
            {botUrl && (
              <a
                href={botUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn lg p w-full"
                onClick={close}
              >
                Telegram&apos;da boshlash
                <ArrowRight aria-hidden />
              </a>
            )}
            <Link href="/login" className="btn lg w-full" onClick={close}>
              O&apos;qituvchilar uchun kirish
            </Link>
          </div>
        </nav>
      )}
    </div>
  );
}
