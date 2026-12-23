"use client";

import { useState } from "react";
import { Panel } from "@/components/grafit";
import { useAction } from "@/components/use-action";
import { useUnsavedGuard } from "@/components/use-unsaved-guard";
import { cn } from "@/lib/utils";
import { saveExamAction, type SettingsForm } from "../_actions";

const HINT = "font-normal text-ink3";
const FIELD = "inp h-11 text-base sm:h-9 sm:text-[13.5px]";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="flex min-w-0 flex-col gap-3.5 border-t border-line pt-4 first:border-t-0 first:pt-0">
      <legend className="cap float-left mb-3.5 w-full">{title}</legend>
      {children}
    </fieldset>
  );
}

function Toggle({
  label,
  hint,
  on,
  onChange,
  disabled,
}: {
  label: string;
  hint: string;
  on: boolean;
  onChange: (on: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className="flex min-h-11 items-center justify-between gap-3 text-left disabled:opacity-60"
    >
      <span className="min-w-0">
        <span className="block text-[13.5px] font-medium text-ink">{label}</span>
        <span className="block text-[12.5px] text-ink3">{hint}</span>
      </span>
      <span className="switch" aria-hidden />
    </button>
  );
}

export function SettingsPanel({ examId, initial, frozen }: { examId: string; initial: SettingsForm; frozen: boolean }) {
  const [f, setF] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const { error, isPending, run } = useAction();
  const dirty = JSON.stringify(f) !== JSON.stringify(saved);
  useUnsavedGuard(dirty);
  const set = <K extends keyof SettingsForm>(k: K, v: SettingsForm[K]) => setF((s) => ({ ...s, [k]: v }));
  const text = (k: "title" | "startsAt" | "endsAt" | "durationMin" | "maxAttempts" | "wrongPenalty" | "passPercent") => ({
    value: f[k],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => set(k, e.target.value),
    className: FIELD,
  });

  return (
    <Panel title="Sozlamalar" className="rise d2">
      <form
        className="flex flex-col gap-5 p-4 sm:p-5"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => saveExamAction(examId, f), () => setSaved(f), "Saqlandi");
        }}
      >
        <Section title="Asosiy">
          <div className="seg w-full [&>button]:flex-1 [&>button]:justify-center max-sm:[&>button]:h-10" role="group" aria-label="Turi">
            {(["olympiad", "test"] as const).map((k) => (
              <button key={k} type="button" aria-pressed={f.kind === k} data-active={f.kind === k} onClick={() => set("kind", k)}>
                {k === "olympiad" ? "Olimpiada" : "Test"}
              </button>
            ))}
          </div>
          <label className="lbl">
            Nomi
            <input {...text("title")} maxLength={200} required />
          </label>
          <label className="lbl">
            <span>
              Tavsif <span className={HINT}>(Markdown va formula mumkin)</span>
            </span>
            <textarea
              value={f.descriptionMd}
              onChange={(e) => set("descriptionMd", e.target.value)}
              rows={4}
              maxLength={20000}
              placeholder="Kimlar uchun, mavzular, sovrinlar…"
              className="inp h-auto py-2 text-base sm:text-[13.5px]"
            />
          </label>
          <label className="lbl">
            Kim ko&apos;radi
            <select value={f.audience} onChange={(e) => set("audience", e.target.value as SettingsForm["audience"])} className={FIELD}>
              <option value="public">Hamma (Mini App ro&apos;yxatida)</option>
              <option value="link">Faqat havolani olganlar</option>
            </select>
          </label>
        </Section>

        <Section title="Vaqt">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="lbl">
              Boshlanishi
              <input type="datetime-local" {...text("startsAt")} />
            </label>
            <label className="lbl">
              Tugashi
              <input type="datetime-local" {...text("endsAt")} />
            </label>
          </div>
          <p className="-mt-1.5 text-[12.5px] text-ink3">
            Toshkent vaqti. {f.kind === "olympiad" ? "Olimpiada uchun ikkalasi ham shart." : "Bo'sh bo'lsa, doim ochiq."}
          </p>
          <label className="lbl">
            Davomiyligi, daqiqa
            <input type="number" inputMode="numeric" min={1} max={600} placeholder="cheklanmagan" {...text("durationMin")} />
            <span className={HINT}>O&apos;quvchi boshlagan paytdan hisoblanadi, tugash vaqtidan oshmaydi.</span>
          </label>
        </Section>

        <Section title="Baholash">
          <div className="grid grid-cols-2 gap-3">
            <label className="lbl">
              Xato uchun jarima
              <input inputMode="decimal" {...text("wrongPenalty")} />
            </label>
            <label className="lbl">
              O&apos;tish chegarasi, %
              <input type="number" inputMode="numeric" min={1} max={100} placeholder="yo'q" {...text("passPercent")} />
            </label>
          </div>
          <label className="lbl">
            Urinishlar soni
            <input type="number" inputMode="numeric" min={1} max={100} placeholder="cheklanmagan" {...text("maxAttempts")} />
            <span className={HINT}>Reytingda eng yaxshi urinish hisoblanadi.</span>
          </label>
        </Section>

        <Section title="Ko'rsatish">
          <label className="lbl">
            To&apos;g&apos;ri javoblar
            <select value={f.review} onChange={(e) => set("review", e.target.value as SettingsForm["review"])} className={FIELD}>
              <option value="submit">Topshirgandan keyin darhol</option>
              <option value="end">Tugash vaqtidan keyin</option>
              <option value="never">Ko&apos;rsatilmaydi</option>
            </select>
          </label>
          <Toggle
            label="Savollarni aralashtirish"
            hint="Har kimga savol va variantlar boshqa tartibda"
            on={f.shuffle}
            onChange={(v) => set("shuffle", v)}
            disabled={frozen}
          />
          <Toggle
            label="Natijalar jadvali"
            hint="Ishtirokchilar o'rinlarni ko'radi (ism va familiya bosh harfi)"
            on={f.showRanking}
            onChange={(v) => set("showRanking", v)}
          />
        </Section>

        {error && (
          <p role="alert" className="text-[13px] text-err">
            {error}
          </p>
        )}
        <button type="submit" className={cn("btn h-11 w-full sm:h-9", dirty && "p")} disabled={isPending || !dirty}>
          {isPending ? "Saqlanmoqda…" : dirty ? "Saqlash" : "Saqlangan"}
        </button>
      </form>
    </Panel>
  );
}
