import type { Metadata } from "next";
import Link from "next/link";
import { CircleAlert } from "lucide-react";
import { AuthShell } from "@/components/auth/auth-shell";
import { findValidPasswordToken } from "@/lib/teachers/password-tokens";
import { SetPasswordForm } from "./set-password-form";

export const metadata: Metadata = {
  title: "Parol o'rnatish — Sadikov Kamal",
  // The URL carries a secret token: keep it out of indexes and referrers.
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function SetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[] }>;
}) {
  const { token } = await searchParams;
  const raw = typeof token === "string" ? token : "";
  const valid = raw ? await findValidPasswordToken(raw) : null;

  return (
    <AuthShell>
      <div className="space-y-8">
        <div className="space-y-2">
          <h1 className="font-display text-5xl leading-none tracking-tight">
            Parol o&apos;rnatish
          </h1>
          {valid && (
            <p className="text-[15px] text-muted-foreground">
              {valid.fullName} · {valid.email}
            </p>
          )}
        </div>
        {valid ? (
          <SetPasswordForm token={raw} />
        ) : (
          <div className="space-y-5">
            <p
              role="alert"
              className="flex items-start gap-2.5 rounded-xl bg-danger-soft px-3.5 py-3 text-sm text-destructive"
            >
              <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              Havola yaroqsiz yoki muddati o&apos;tgan. Administratordan yangi havola so&apos;rang.
            </p>
            <Link
              href="/login"
              className="inline-flex h-11 items-center rounded-xl border border-input bg-card px-5 text-sm font-medium transition-colors hover:bg-muted"
            >
              Kirish sahifasiga
            </Link>
          </div>
        )}
      </div>
    </AuthShell>
  );
}
