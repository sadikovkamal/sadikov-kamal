import type { Metadata } from "next";
import Link from "next/link";
import { Clock } from "lucide-react";
import { findValidPasswordToken } from "@/lib/teachers/password-tokens";
import { AuthShell, AuthTitle } from "../login/auth-shell";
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
      {valid ? (
        <div className="rise flex flex-col gap-6">
          <AuthTitle title="Parol o'rnatish">
            <span className="text-ink">{valid.fullName}</span>
            <span className="subtle"> · </span>
            <span className="mono text-[13px] break-all">{valid.email}</span>
          </AuthTitle>
          <SetPasswordForm token={raw} />
        </div>
      ) : (
        <div className="rise flex flex-col items-start gap-4">
          <span className="flex size-10 items-center justify-center rounded-[10px] bg-warn-soft text-warn">
            <Clock className="size-5" aria-hidden />
          </span>
          <AuthTitle title="Havola yaroqsiz yoki muddati o'tgan">
            Parol havolasi bir marta va 48 soat ishlaydi. Administratordan
            yangisini so&apos;rang.
          </AuthTitle>
          <Link href="/login" className="btn lg mt-2 w-full sm:w-auto">
            Kirish sahifasiga
          </Link>
        </div>
      )}
    </AuthShell>
  );
}
