"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CopyField } from "@/components/copy-button";
import { updateCourseSalesAction } from "../../_actions";
import { ErrorText, useAction } from "../../course-ui";

/** Price of the course in the Mini App, and the link that opens its offer page. */
export function SalesForm({
  courseId,
  published,
  initial,
  link,
}: {
  courseId: string;
  published: boolean;
  /** "" = not set */
  initial: { priceUzs: string; priceStars: string };
  /** null without TELEGRAM_BOT_USERNAME */
  link: string | null;
}) {
  const [s, setS] = useState(initial);
  const { error, isPending, run } = useAction();
  return (
    <form
      className="card rise max-w-3xl overflow-hidden"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => updateCourseSalesAction({ courseId, ...s }), null, "Narx saqlandi");
      }}
    >
      <div className="flex flex-col gap-1 border-b border-line px-4 py-4 sm:px-6">
        <h2 className="text-[15px] font-semibold text-ink">Sotuv</h2>
        <p className="text-[13px] text-ink3">
          Narx qo&apos;yilsa, kurs Telegram ilovada sotuvga chiqadi. 0 — bepul. Bo&apos;sh — faqat 100% promokod,
          taklif havolasi yoki siz biriktirgan o&apos;quvchilar uchun.
        </p>
      </div>
      <fieldset disabled={isPending} className="flex flex-col gap-4 px-4 py-5 sm:px-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="lbl" htmlFor="c-uzs">
            Narxi, so&apos;m
            <Input
              id="c-uzs"
              type="number"
              inputMode="numeric"
              min={0}
              step={1}
              placeholder="Sotuvda emas"
              className="mono max-sm:h-11"
              value={s.priceUzs}
              onChange={(e) => setS({ ...s, priceUzs: e.target.value })}
            />
          </label>
          <label className="lbl" htmlFor="c-stars">
            Narxi, Telegram Stars (ixtiyoriy)
            <Input
              id="c-stars"
              type="number"
              inputMode="numeric"
              min={0}
              max={10000}
              step={1}
              placeholder="—"
              className="mono max-sm:h-11"
              value={s.priceStars}
              onChange={(e) => setS({ ...s, priceStars: e.target.value })}
            />
          </label>
        </div>
        {link && (
          <div className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium text-ink">Kurs havolasi</span>
            <CopyField value={link} label="Kurs havolasi" />
            <span className="text-[12.5px] text-ink3">
              {published
                ? "Kanalga yoki o'quvchiga yuboring: kurs sahifasi Telegram ichida ochiladi."
                : "Havola kurs nashr etilgandan keyin ishlaydi."}
            </span>
          </div>
        )}
        <ErrorText error={error} />
      </fieldset>
      <div className="border-t border-line bg-s2 px-4 py-3.5 sm:px-6">
        <Button type="submit" className="max-sm:h-11 max-sm:w-full" disabled={isPending}>
          {isPending ? "Saqlanmoqda…" : "Narxni saqlash"}
        </Button>
      </div>
    </form>
  );
}
