"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  AuthError,
  PasswordField,
  useErrorState,
} from "../login/auth-fields";
import { setPasswordAction } from "./actions";

const MIN = 12;

/** Visual-only strength hint; the server enforces the real rule (min 12). */
function strength(pw: string) {
  if (!pw) return { score: 0, label: "", tone: "" };
  let score = 0;
  if (pw.length >= MIN) score++;
  if (/\d/.test(pw)) score++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score++;
  if (/[^A-Za-z0-9]/.test(pw)) score++;
  if (pw.length < MIN) {
    return { score: Math.min(score, 1), label: `Qisqa · kamida ${MIN} ta belgi`, tone: "err" };
  }
  if (score <= 2) return { score, label: "O'rtacha · raqam yoki belgi qo'shing", tone: "warn" };
  return { score, label: "Kuchli", tone: "ok" };
}

export function SetPasswordForm({ token }: { token: string }) {
  const { error, nonce, errorId, clear, fail } = useErrorState();
  const [isPending, startTransition] = useTransition();
  const [pw, setPw] = useState("");
  const [confirm, setConfirm] = useState("");
  const s = strength(pw);
  const mismatch = confirm.length > 0 && confirm !== pw;
  const barColor =
    s.tone === "ok" ? "bg-ok" : s.tone === "warn" ? "bg-warn" : "bg-err";

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        clear();
        const formData = new FormData(e.currentTarget);
        startTransition(async () => {
          const result = await setPasswordAction(formData);
          if (result?.error) fail(result.error);
        });
      }}
      className="flex flex-col gap-[18px]"
      aria-busy={isPending}
    >
      <input type="hidden" name="token" value={token} />
      {error && <AuthError id={errorId} message={error} nonce={nonce} />}
      <PasswordField
        id="password"
        name="password"
        label="Yangi parol"
        required
        minLength={MIN}
        autoComplete="new-password"
        value={pw}
        onChange={(e) => setPw(e.target.value)}
        aria-describedby="password-hint"
        aria-invalid={error ? true : undefined}
        hint={
          <div className="flex flex-col gap-1.5 pt-0.5">
            <div className="grid grid-cols-4 gap-1" aria-hidden>
              {[0, 1, 2, 3].map((i) => (
                <span key={i} className="block h-1.5 overflow-hidden rounded-full bg-s3">
                  <i
                    className={cn(
                      "block h-full rounded-full transition-[width] duration-300",
                      barColor
                    )}
                    style={{ width: i < s.score ? "100%" : "0%" }}
                  />
                </span>
              ))}
            </div>
            <p
              id="password-hint"
              aria-live="polite"
              className={cn(
                "text-xs",
                s.tone === "ok" && "text-ok",
                s.tone === "warn" && "text-warn",
                s.tone === "err" && "text-err",
                !s.tone && "text-ink3"
              )}
            >
              {s.label || `Kamida ${MIN} ta belgi.`}
            </p>
          </div>
        }
      />
      <PasswordField
        id="confirm"
        name="confirm"
        label="Parolni takrorlang"
        required
        autoComplete="new-password"
        value={confirm}
        onChange={(e) => setConfirm(e.target.value)}
        aria-invalid={mismatch || undefined}
        aria-describedby={mismatch ? "confirm-hint" : undefined}
        hint={
          mismatch ? (
            <p id="confirm-hint" className="text-xs text-err">
              Parollar bir xil emas
            </p>
          ) : null
        }
      />
      <Button type="submit" size="lg" className="mt-1 w-full" disabled={isPending}>
        {isPending ? (
          <>
            <span className="spin border-current/30 border-t-current" aria-hidden />
            Saqlanmoqda…
          </>
        ) : (
          "Saqlash va kirish"
        )}
      </Button>
    </form>
  );
}
