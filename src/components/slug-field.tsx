"use client";

import { Input } from "@/components/ui/input";

/**
 * Optional `slug` input shared by the topic, source and age-category
 * dialogs: the teacher's own handle (e.g. N1.5, M3781) that imports may
 * use instead of the code.
 */
export function SlugField({
  id,
  value,
  onChange,
  placeholder,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  const invalid = value.trim() !== "" && !/^[A-Za-z0-9._-]{1,64}$/.test(value.trim());
  return (
    <div className="lbl">
      <label htmlFor={id}>
        Slug <span className="font-normal text-ink3">· ixtiyoriy, importda kod o&apos;rnida</span>
      </label>
      <Input
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        maxLength={64}
        spellCheck={false}
        autoComplete="off"
        aria-invalid={invalid || undefined}
        className="mono h-11 sm:h-9"
      />
      {invalid && (
        <p className="text-[12px] text-err">Faqat harf, raqam, nuqta, chiziqcha va pastki chiziq.</p>
      )}
    </div>
  );
}
