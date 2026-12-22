"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAction } from "@/components/use-action";
import { createPromoAction, togglePromoAction } from "../_actions/sales";

const EMPTY = { code: "", courseId: "", percentOff: "100", maxUses: "1", expiresAt: "", note: "" };

export function PromoForm({ courses }: { courses: { id: string; title: string }[] }) {
  const [s, setS] = useState(EMPTY);
  const { error, isPending, run } = useAction();
  const field = (k: keyof typeof EMPTY) => ({
    id: `p-${k}`,
    value: s[k],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setS({ ...s, [k]: e.target.value }),
  });
  return (
    <form
      className="flex flex-col gap-3.5"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => createPromoAction(s), () => setS({ ...EMPTY, courseId: s.courseId }), "Promokod yaratildi");
      }}
    >
      <label className="lbl" htmlFor="p-courseId">
        Kurs
        <select {...field("courseId")} className="inp h-11 text-base sm:h-9 md:text-sm">
          <option value="">Barcha kurslar</option>
          {courses.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title}
            </option>
          ))}
        </select>
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="lbl" htmlFor="p-percentOff">
          Chegirma, %
          <Input {...field("percentOff")} type="number" inputMode="numeric" min={1} max={100} required className="mono max-sm:h-11" />
        </label>
        <label className="lbl" htmlFor="p-maxUses">
          Necha marta
          <Input {...field("maxUses")} type="number" inputMode="numeric" min={1} placeholder="∞" className="mono max-sm:h-11" />
        </label>
      </div>
      <label className="lbl" htmlFor="p-code">
        Kod
        <Input
          {...field("code")}
          placeholder="Bo'sh — o'zi yaratiladi"
          maxLength={24}
          autoComplete="off"
          className="mono uppercase placeholder:normal-case max-sm:h-11"
        />
      </label>
      <label className="lbl" htmlFor="p-expiresAt">
        Amal qilish muddati (ixtiyoriy)
        <Input {...field("expiresAt")} type="datetime-local" className="max-sm:h-11" />
      </label>
      <label className="lbl" htmlFor="p-note">
        Izoh, faqat sizga
        <Input {...field("note")} maxLength={200} placeholder="Masalan: 7-A sinf" className="max-sm:h-11" />
      </label>
      {error && (
        <p role="alert" className="text-[13px] text-err">
          {error}
        </p>
      )}
      <Button type="submit" className="max-sm:h-11" disabled={isPending}>
        {isPending ? "Yaratilmoqda…" : "Yaratish"}
      </Button>
    </form>
  );
}

export function PromoToggle({ id, disabled }: { id: string; disabled: boolean }) {
  const { error, isPending, run } = useAction();
  return (
    <>
      {error && <span className="mr-2 text-[12px] text-err">{error}</span>}
      <Button
        size="sm"
        variant="ghost"
        className="max-sm:h-11"
        disabled={isPending}
        onClick={() =>
          run(() => togglePromoAction({ id, disabled: !disabled }), null, disabled ? "Promokod yoqildi" : "Promokod to'xtatildi")
        }
      >
        {disabled ? "Yoqish" : "To'xtatish"}
      </Button>
    </>
  );
}
