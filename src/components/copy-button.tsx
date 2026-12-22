"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/** Copy-to-clipboard button: turns green for 1.6s, falls back to selecting the input. */
export function CopyButton({
  text,
  inputRef,
  className,
}: {
  text: string;
  inputRef: React.RefObject<HTMLInputElement | null>;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(t);
  }, [copied]);
  return (
    <Button
      type="button"
      variant="outline"
      className={cn(
        "h-11 sm:h-9",
        copied && "border-[color-mix(in_oklab,var(--g-ok)_45%,transparent)] text-ok hover:text-ok",
        className
      )}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
        } catch {
          // Clipboard blocked (permission / insecure context): select for Ctrl+C.
          inputRef.current?.select();
        }
      }}
    >
      {copied ? <Check data-icon="inline-start" /> : <Copy data-icon="inline-start" />}
      <span aria-live="polite">{copied ? "Nusxalandi" : "Nusxalash"}</span>
    </Button>
  );
}

/** A read-only link with its copy button. */
export function CopyField({ value, label }: { value: string; label: string }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <div className="flex min-w-0 items-center gap-2">
      <Input
        ref={ref}
        readOnly
        value={value}
        aria-label={label}
        onFocus={(e) => e.target.select()}
        className="mono h-11 min-w-0 flex-1 text-base sm:h-9 sm:text-[12.5px] md:text-[12.5px]"
      />
      <CopyButton text={value} inputRef={ref} />
    </div>
  );
}
