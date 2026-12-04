"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { FormError, PasswordInput, Spinner } from "@/components/auth/fields";
import { setPasswordAction } from "./actions";

export function SetPasswordForm({ token }: { token: string }) {
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        const formData = new FormData(e.currentTarget);
        startTransition(async () => {
          const result = await setPasswordAction(formData);
          if (result?.error) setError(result.error);
        });
      }}
      className="space-y-5"
    >
      <input type="hidden" name="token" value={token} />
      <div className="space-y-2">
        <Label htmlFor="password">Yangi parol</Label>
        <PasswordInput
          id="password"
          name="password"
          required
          minLength={12}
          autoComplete="new-password"
        />
        <p className="text-xs text-muted-foreground">Kamida 12 ta belgi.</p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="confirm">Parolni takrorlang</Label>
        <PasswordInput
          id="confirm"
          name="confirm"
          required
          autoComplete="new-password"
        />
      </div>
      <FormError message={error} />
      <Button type="submit" size="lg" className="w-full" disabled={isPending}>
        {isPending && <Spinner />}
        {isPending ? "Saqlanmoqda…" : "Parolni saqlash"}
      </Button>
    </form>
  );
}
