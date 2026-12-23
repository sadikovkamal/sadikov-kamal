"use client";

import { useState } from "react";
import { Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { updateCourseSettingsAction } from "../../_actions";
import { ErrorText, useAction } from "../../course-ui";

interface Settings {
  courseId: string;
  title: string;
  descriptionMd: string;
  /** "" = none */
  programId: string;
  outcome: string;
  /** External ids of courses to take first. */
  requires: string[];
  sequentialUnlock: boolean;
  solutionVisibility: "never" | "after_submit" | "after_graded" | "always";
  completionRule: "attempt" | "passed";
  /** "" = unlimited */
  maxAttempts: string;
}

const VISIBILITY = [
  ["never", "Hech qachon"],
  ["after_submit", "Urinishlar tugagach"],
  ["always", "Doim"],
] as const;

const COMPLETION = [
  ["passed", "To'g'ri javob berilganda"],
  ["attempt", "Har qanday javob berilganda"],
] as const;

export function SettingsForm({
  initial,
  programs,
  courses,
}: {
  initial: Settings;
  programs: { id: string; title: string }[];
  courses: { externalId: string; title: string }[];
}) {
  const courseTitle = new Map(courses.map((c) => [c.externalId, c.title]));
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
      <fieldset disabled={isPending} className="flex flex-col gap-5 px-4 py-5 sm:px-6">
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
        <label className="lbl" htmlFor="c-outcome">
          Natija
          <Textarea
            id="c-outcome"
            rows={2}
            maxLength={1000}
            placeholder="Kursni tugatgan o'quvchi nima qila oladi?"
            value={s.outcome}
            onChange={(e) => set({ outcome: e.target.value })}
          />
        </label>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="lbl" htmlFor="c-program">
            Katta kurs
            <select
              id="c-program"
              className="inp h-11 text-base sm:h-9 md:text-sm"
              value={s.programId}
              onChange={(e) => set({ programId: e.target.value })}
            >
              <option value="">Katta kursga kirmaydi</option>
              {programs.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
            {programs.length === 0 && (
              <span className="font-normal text-ink3">Katta kurslar ZIP import bilan qo&apos;shiladi.</span>
            )}
          </label>
          <div className="flex min-w-0 flex-col gap-1.5">
            <label className="lbl" htmlFor="c-requires">
              Avval o&apos;tiladi
              <select
                id="c-requires"
                aria-describedby="c-requires-hint"
                className="inp h-11 text-base sm:h-9 md:text-sm"
                value=""
                onChange={(e) => e.target.value && set({ requires: [...s.requires, e.target.value] })}
              >
                <option value="">Kurs qo&apos;shish…</option>
                {courses
                  .filter((c) => !s.requires.includes(c.externalId))
                  .map((c) => (
                    <option key={c.externalId} value={c.externalId}>
                      {c.externalId} · {c.title}
                    </option>
                  ))}
              </select>
            </label>
            {s.requires.length > 0 && (
              <ul className="flex flex-wrap gap-1.5" aria-label="Avval o'tiladigan kurslar">
                {s.requires.map((ext) => (
                  <li key={ext} className="chip h-auto max-w-full gap-1.5 py-1 pr-1 whitespace-normal">
                    <span className="min-w-0">
                      <span className="mono">{ext}</span>
                      {" · "}
                      {courseTitle.get(ext) ?? "hali import qilinmagan"}
                    </span>
                    <button
                      type="button"
                      className="flex size-7 shrink-0 items-center justify-center rounded-[6px] hover:bg-s2 max-sm:size-9"
                      aria-label={`${ext} kursini ro'yxatdan olish`}
                      onClick={() => set({ requires: s.requires.filter((x) => x !== ext) })}
                    >
                      <X className="size-3.5" aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <span id="c-requires-hint" className="text-[12.5px] text-ink3">
              Tavsiya: o&apos;quvchiga ko&apos;rinadi, kirishni to&apos;smaydi. Ro&apos;yxatda ID&apos;si bor kurslar.
            </span>
          </div>
        </div>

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
              Keyingi qadam oldingilari bajarilgandan keyin ochiladi. Qo&apos;shimcha kichik
              kurslar keyingilarni to&apos;smaydi. O&apos;chiq bo&apos;lsa,
              hamma bo&apos;limlar ochiq.
            </span>
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="lbl" htmlFor="c-vis">
            Testning to&apos;g&apos;ri javobini ko&apos;rsatish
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
            Test qachon bajarilgan hisoblanadi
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
              Masala o&apos;quvchi &ldquo;Yechdim&rdquo; deb belgilaganda yoki ustoz baholaganda bajariladi. Masala
              javobi va yechimi o&apos;quvchiga hech qachon ko&apos;rinmaydi, faqat ustoziga.
            </span>
          </label>
          <label className="lbl" htmlFor="c-att">
            Testga urinishlar soni (bo&apos;sh = cheksiz)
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
    </form>
  );
}
