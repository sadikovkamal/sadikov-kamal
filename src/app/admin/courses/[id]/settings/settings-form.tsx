"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { updateCourseSettingsAction } from "../../_actions";
import { ErrorText, useAction } from "../../course-ui";

interface Settings {
  courseId: string;
  title: string;
  descriptionMd: string;
  sequentialUnlock: boolean;
  solutionVisibility: "never" | "after_submit" | "after_graded" | "always";
  /** "" = unlimited */
  maxAttempts: string;
}

const VISIBILITY = [
  ["never", "Hech qachon"],
  ["after_submit", "Yechim yuborilgandan keyin"],
  ["after_graded", "Baholangandan keyin"],
  ["always", "Doim"],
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
      className="max-w-2xl space-y-5 rounded-2xl ring-1 ring-foreground/10 bg-card p-5"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => updateCourseSettingsAction(s), () => setSaved(true));
      }}
    >
      <fieldset disabled={readOnly || isPending} className="space-y-5">
        <div className="space-y-1">
          <Label htmlFor="c-title">Kurs nomi</Label>
          <Input id="c-title" value={s.title} onChange={(e) => set({ title: e.target.value })} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="c-desc">Tavsif</Label>
          <Textarea
            id="c-desc"
            rows={4}
            value={s.descriptionMd}
            onChange={(e) => set({ descriptionMd: e.target.value })}
          />
        </div>
        <label className="flex cursor-pointer items-center gap-3 rounded-xl bg-muted/60 px-4 py-3 text-sm">
          <input
            type="checkbox"
            role="switch"
            className="peer sr-only"
            checked={s.sequentialUnlock}
            onChange={(e) => set({ sequentialUnlock: e.target.checked })}
          />
          <span
            aria-hidden
            className="relative h-6 w-10 shrink-0 rounded-full bg-foreground/20 transition-colors peer-checked:bg-primary peer-focus-visible:ring-2 peer-focus-visible:ring-ring after:absolute after:top-0.5 after:left-0.5 after:size-5 after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:after:translate-x-4"
          />
          <span>
            <span className="font-medium">Ketma-ket ochilish</span>
            <span className="block text-xs text-muted-foreground">
              Keyingi qism oldingi steplar bajarilgandan keyin ochiladi. O&apos;chiq bo&apos;lsa,
              hamma bo&apos;limlar ochiq.
            </span>
          </span>
        </label>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-1">
          <Label htmlFor="c-vis">Masala yechimini o&apos;quvchiga ko&apos;rsatish</Label>
          <select
            id="c-vis"
            className="h-9 w-full rounded-lg border border-input bg-transparent px-2 text-sm"
            value={s.solutionVisibility}
            onChange={(e) => set({ solutionVisibility: e.target.value as Settings["solutionVisibility"] })}
          >
            {VISIBILITY.map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="c-att">Urinishlar soni (bo&apos;sh = cheksiz)</Label>
          <Input
            id="c-att"
            type="number"
            min={1}
            max={100}
            value={s.maxAttempts}
            onChange={(e) => set({ maxAttempts: e.target.value })}
          />
        </div>
        </div>
      </fieldset>
      <ErrorText error={error} />
      {!readOnly && (
        <div className="flex items-center gap-3">
          <Button type="submit" disabled={isPending || !s.title.trim()}>
            {isPending ? "Saqlanmoqda…" : "Saqlash"}
          </Button>
          {saved && <span role="status" className="text-sm text-muted-foreground">Saqlandi</span>}
        </div>
      )}
    </form>
  );
}
