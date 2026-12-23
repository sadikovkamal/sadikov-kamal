"use client";

import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Share2 } from "lucide-react";
import { Difficulty } from "@/components/grafit";
import { cn } from "@/lib/utils";
import { shareLink, useTelegram } from "./telegram-provider";
import { invalidateTg } from "./tg-load";

/** Lists, numbers and places change after an answer. */
export const invalidatePractice = () =>
  invalidateTg("/api/tg/bank", "/api/tg/home", "/api/tg/profile", "/api/tg/ranking");

/** Code, level, topics and "share" above a public problem or question. */
export function ItemHeader({
  title,
  code,
  level,
  topics,
  source,
  link,
}: {
  title: string;
  code: string;
  level: number | null;
  topics: string[];
  source?: string | null;
  link: string | null;
}) {
  const { webApp } = useTelegram();
  return (
    <header className="rise flex flex-col gap-2.5">
      <div className="flex min-h-11 items-center justify-between gap-2">
        <h1 className="flex items-baseline gap-2">
          <span className="disp text-[22px] text-ink">{title}</span>
          <span className="mono subtle text-[13px]">{code}</span>
        </h1>
        {link && (
          <button type="button" className="btn g size-11 p-0!" aria-label="Ulashish" onClick={() => shareLink(webApp, link, `${title} ${code}`)}>
            <Share2 aria-hidden />
          </button>
        )}
      </div>
      {(topics.length > 0 || source || (level ?? 0) > 0) && (
        <div className="flex flex-wrap items-center gap-2">
          {level !== null && level > 0 && (
            <span className="chip">
              <Difficulty value={level} />
            </span>
          )}
          {topics.map((t) => (
            <span key={t} className="chip a h-auto! py-0.5 whitespace-normal!">
              {t}
            </span>
          ))}
          {source && <span className="chip o h-auto! py-0.5 whitespace-normal!">{source}</span>}
        </div>
      )}
    </header>
  );
}

/** Previous / next in the list; `next` is the main step once this one is done. */
export function ItemNav({ base, prev, next, done }: { base: "p" | "t"; prev: string | null; next: string | null; done: boolean }) {
  const router = useRouter();
  const { haptic } = useTelegram();
  // replace, not push: "back" returns to the list.
  const go = (code: string | null) => {
    if (!code) return;
    haptic("tap");
    router.replace(`/tg/${base}/${code}`);
  };
  return (
    <nav className="mt-auto grid grid-cols-2 gap-2 pt-2" aria-label="Boshqalari">
      <button type="button" className="btn lg w-full" disabled={!prev} onClick={() => go(prev)}>
        <ChevronLeft aria-hidden />
        Oldingi
      </button>
      <button type="button" className={cn("btn lg w-full", done && next && "p")} disabled={!next} onClick={() => go(next)}>
        Keyingi
        <ChevronRight aria-hidden />
      </button>
    </nav>
  );
}
