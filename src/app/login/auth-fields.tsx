"use client";

import { useId, useState, type ComponentProps, type ReactNode } from "react";
import { CircleAlert } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/** 44px on phones (touch + 16px text, no iOS zoom), 40px from sm up. */
export const AUTH_INPUT = "h-11 sm:h-10";

/** Label + input column with an optional right-side slot and hint. */
export function AuthField({
  id,
  label,
  aside,
  hint,
  children,
}: {
  id: string;
  label: string;
  aside?: ReactNode;
  hint?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex min-h-5 items-center justify-between gap-2">
        <label htmlFor={id} className="text-[12.5px] font-medium text-ink2">
          {label}
        </label>
        {aside}
      </div>
      {children}
      {hint}
    </div>
  );
}

/** Password input with a "Ko'rsatish / Yashirish" toggle. */
export function PasswordField({
  id,
  label,
  hint,
  className,
  ...props
}: Omit<ComponentProps<"input">, "type" | "id"> & {
  id: string;
  label: string;
  hint?: ReactNode;
}) {
  const [shown, setShown] = useState(false);
  return (
    <AuthField
      id={id}
      label={label}
      hint={hint}
      aside={
        <button
          type="button"
          className="-my-2 inline-flex h-9 items-center rounded-md px-1.5 text-[12.5px] font-medium text-acc-ink hover:bg-s2 sm:h-6"
          aria-controls={id}
          aria-pressed={shown}
          onClick={() => setShown((v) => !v)}
        >
          {shown ? "Yashirish" : "Ko'rsatish"}
        </button>
      }
    >
      <Input
        id={id}
        type={shown ? "text" : "password"}
        className={cn(AUTH_INPUT, className)}
        {...props}
      />
    </AuthField>
  );
}

/**
 * Form-level error. `nonce` changes on every failed submit so the
 * shake replays even when the message is the same.
 */
export function AuthError({
  id,
  message,
  nonce,
}: {
  id: string;
  message: string;
  nonce: number;
}) {
  return (
    <div
      key={nonce}
      id={id}
      role="alert"
      className="shake flex items-start gap-2.5 rounded-lg bg-err-soft px-3 py-2.5 text-[13px] text-err"
    >
      <CircleAlert className="mt-px size-4 shrink-0" aria-hidden />
      <span>{message}</span>
    </div>
  );
}

export function useErrorState() {
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const errorId = useId();
  return {
    error,
    nonce,
    errorId,
    clear: () => setError(null),
    fail: (msg: string) => {
      setError(msg);
      setNonce((n) => n + 1);
    },
  };
}
