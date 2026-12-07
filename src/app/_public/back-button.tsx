"use client";

import { ChevronLeft } from "lucide-react";
import { useRouter } from "next/navigation";

/** "‹ Orqaga" for error pages: history back, or home when there is none. */
export function BackButton({ className = "btn" }: { className?: string }) {
  const router = useRouter();
  return (
    <button
      type="button"
      className={className}
      onClick={() => {
        if (window.history.length > 1) router.back();
        else router.push("/");
      }}
    >
      <ChevronLeft aria-hidden />
      Orqaga
    </button>
  );
}
