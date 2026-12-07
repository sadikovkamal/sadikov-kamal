"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { loginAction } from "./actions";
import {
  AUTH_INPUT,
  AuthError,
  AuthField,
  PasswordField,
  useErrorState,
} from "./auth-fields";
import { TurnstileWidget } from "./turnstile-widget";

export function LoginForm({ next }: { next?: string }) {
  const { error, nonce, errorId, clear, fail } = useErrorState();
  const [isPending, startTransition] = useTransition();
  const [captcha, setCaptcha] = useState<string | null>(null);
  const [captchaRound, setCaptchaRound] = useState(0);
  const invalid = error ? true : undefined;
  const describedBy = error ? errorId : undefined;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        clear();
        const formData = new FormData(e.currentTarget);
        startTransition(async () => {
          const result = await loginAction(formData);
          if (result?.error) {
            setCaptcha(result.captchaSiteKey ?? null);
            setCaptchaRound((n) => n + 1);
            fail(result.error);
          }
        });
      }}
      className="flex flex-col gap-[18px]"
      aria-busy={isPending}
    >
      <input type="hidden" name="next" value={next ?? ""} />
      {error && <AuthError id={errorId} message={error} nonce={nonce} />}
      <AuthField id="email" label="Email">
        <Input
          id="email"
          name="email"
          type="email"
          required
          autoComplete="email"
          inputMode="email"
          autoCapitalize="none"
          spellCheck={false}
          className={AUTH_INPUT}
          aria-invalid={invalid}
          aria-describedby={describedBy}
        />
      </AuthField>
      <PasswordField
        id="password"
        name="password"
        label="Parol"
        required
        autoComplete="current-password"
        aria-invalid={invalid}
        aria-describedby={describedBy}
      />
      {captcha && <TurnstileWidget siteKey={captcha} renderKey={captchaRound} />}
      <Button type="submit" size="lg" className="mt-1 w-full" disabled={isPending}>
        {isPending ? (
          <>
            <span className="spin border-current/30 border-t-current" aria-hidden />
            Kirilmoqda…
          </>
        ) : (
          <>
            Kirish
            <kbd className="kbd hidden border-current/25 bg-current/15 text-current sm:inline-flex" aria-hidden>
              ↵
            </kbd>
          </>
        )}
      </Button>
      <p className="subtle text-[13px]">
        Parolni unutdingizmi? Administratordan yangi havola so&apos;rang.
      </p>
    </form>
  );
}
