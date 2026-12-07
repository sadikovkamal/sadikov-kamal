"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { updateCourseSettingsAction } from "../../_actions";
import { ErrorText, useAction } from "../../course-ui";

interface Settings {
  courseId: string;
  title: string;
  descriptionMd: string;
  sequentialUnlock: boolean;
  solutionVisibility: "never" | "after_submit" | "after_graded" | "always";
  completionRule: "attempt" | "passed";
  /** "" = unlimited */
  maxAttempts: string;
}

const VISIBILITY = [
  ["never", "Hech qachon"],
  ["after_submit", "Yechim yuborilgandan keyin"],
  ["after_graded", "Baholangandan keyin"],
  ["always", "Doim"],
] as const;

const COMPLETION = [
  ["passed", "To'g'ri javob yoki baholangan yechim"],
  ["attempt", "Har qanday javob yoki yuborilgan yechim"],
] as const;

export function SettingsForm({ initial, readOnly }: { initial: Settings; readOnly: boolean }) {
  const [s, setS] = useState(initial);
  const [saved, setSaved] = useState(false);
  const { error, isPending, run } = useAction();
  const set = (patch: Partial<Settings>) => {
    setSaved(false);
    setS({ ...s, ...patch });
  };

  return (
    <form
      className="card rise max-w-3xl overflow-hidden"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => updateCourseSettingsAction(s), () => setSaved(true));
      }}
    >
      <div className="flex flex-col gap-1 border-b border-line px-4 py-4 sm:px-6">
        <h2 className="text-[15px] font-semibold text-ink">Kurs sozlamalari</h2>
        <p className="text-[13px] text-ink3">
          Nom, tavsif va o&apos;quvchilar uchun qoidalar. O&apos;zgarishlar darhol kuchga kiradi.
        </p>
      </div>
      <fieldset disabled={readOnly || isPending} className="flex flex-col gap-5 px-4 py-5 sm:px-6">
        <label className="lbl" htmlFor="c-title">
          Kurs nomi
          <Input
            id="c-title"
            value={s.title}
            onChange={(e) => set({ title: e.target.value })}
            className="max-sm:h-11"
          />
        </label>
        <label className="lbl" htmlFor="c-desc">
          Tavsif
          <Textarea
            id="c-desc"
            rows={4}
            value={s.descriptionMd}
            onChange={(e) => set({ descriptionMd: e.target.value })}
          />
          <span className="font-normal text-ink3">Markdown va LaTeX formulalar qo&apos;llab-quvvatlanadi.</span>
        </label>

        <div className="flex items-start gap-3 rounded-[10px] border border-line p-3 sm:p-4">
          <button
            type="button"
            role="switch"
            aria-checked={s.sequentialUnlock}
            aria-labelledby="c-seq-label"
            aria-describedby="c-seq-hint"
            className="switch mt-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acc-ink disabled:cursor-not-allowed disabled:opacity-50"
            onClick={() => set({ sequentialUnlock: !s.sequentialUnlock })}
          />
          <span className="flex min-w-0 flex-col gap-0.5 text-[13.5px]">
            <span id="c-seq-label" className="font-medium text-ink">
              Ketma-ket ochilish
            </span>
            <span id="c-seq-hint" className="text-[12.5px] text-ink3">
              Keyingi qism oldingi steplar bajarilgandan keyin ochiladi. O&apos;chiq bo&apos;lsa,
              hamma bo&apos;limlar ochiq.
            </span>
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="lbl" htmlFor="c-vis">
            Masala yechimini o&apos;quvchiga ko&apos;rsatish
            <select
              id="c-vis"
              className="inp h-11 text-base sm:h-9 md:text-sm"
              value={s.solutionVisibility}
              onChange={(e) => set({ solutionVisibility: e.target.value as Settings["solutionVisibility"] })}
            >
              {VISIBILITY.map(([v, label]) => (
                <option key={v} value={v}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="lbl sm:col-span-2" htmlFor="c-done">
            Qadam qachon bajarilgan hisoblanadi
            <select
              id="c-done"
              aria-describedby="c-done-hint"
              className="inp h-11 text-base sm:h-9 md:text-sm"
              value={s.completionRule}
              onChange={(e) => set({ completionRule: e.target.value as Settings["completionRule"] })}
            >
              {COMPLETION.map(([v, label]) => (
                <option key={v} value={v}>
                  {label}
                </option>
              ))}
            </select>
            <span id="c-done-hint" className="font-normal text-ink3">
              Ketma-ket ochilishda keyingi qadam shundan keyin ochiladi. Test: noto&apos;g&apos;ri
              javobda urinishlar tugaguncha yoki muddat o&apos;tguncha ochiq qoladi.
            </span>
          </label>
          <label className="lbl" htmlFor="c-att">
            Urinishlar soni (bo&apos;sh = cheksiz)
            <Input
              id="c-att"
              type="number"
              inputMode="numeric"
              min={1}
              max={100}
              placeholder="∞"
              className="mono max-sm:h-11"
              value={s.maxAttempts}
              onChange={(e) => set({ maxAttempts: e.target.value })}
            />
          </label>
        </div>
        <ErrorText error={error} />
      </fieldset>
      {!readOnly && (
        <div className="flex flex-wrap items-center gap-3 border-t border-line bg-s2 px-4 py-3.5 sm:px-6">
          <Button type="submit" className="max-sm:h-11 max-sm:flex-1" disabled={isPending || !s.title.trim()}>
            {isPending ? "Saqlanmoqda…" : "Saqlash"}
          </Button>
          {saved && (
            <span role="status" className="rise flex items-center gap-1.5 text-[12.5px] text-ok">
              <Check className="size-3.5" aria-hidden />
              Saqlandi
            </span>
          )}
        </div>
      )}
    </form>
  );
}
