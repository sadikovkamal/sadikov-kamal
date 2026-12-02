import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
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
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-sm space-y-8">
        <div className="text-center space-y-3">
          <Link href="/" className="inline-block" aria-label="Sadikov Kamal">
            <Image
              src="/brand/sk-logo.webp"
              alt=""
              width={48}
              height={48}
              priority
              aria-hidden
            />
          </Link>
          <div className="space-y-1">
            <h1 className="font-display text-3xl tracking-tight">
              Parol o&apos;rnatish
            </h1>
            {valid && (
              <p className="text-muted-foreground text-sm">
                {valid.fullName} · {valid.email}
              </p>
            )}
          </div>
        </div>
        {valid ? (
          <SetPasswordForm token={raw} />
        ) : (
          <div className="space-y-4 text-center text-sm">
            <p className="text-destructive">
              Havola yaroqsiz yoki muddati o&apos;tgan.
            </p>
            <p className="text-muted-foreground">
              Administratordan yangi havola so&apos;rang.
            </p>
            <Link href="/login" className="underline underline-offset-4">
              Kirish sahifasiga
            </Link>
          </div>
        )}
      </div>
    </main>
  );
}
