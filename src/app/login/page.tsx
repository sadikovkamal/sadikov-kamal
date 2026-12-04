import type { Metadata } from "next";
import { CircleCheck } from "lucide-react";
import { redirect } from "next/navigation";
import { getCurrentUser, homePathFor } from "@/lib/auth";
import { AuthShell } from "@/components/auth/auth-shell";
import { LoginForm } from "./login-form";

export const metadata: Metadata = {
  title: "Kirish — Sadikov Kamal",
  description: "Sadikov Kamal o'qituvchi va administrator paneliga kirish.",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; password?: string }>;
}) {
  const user = await getCurrentUser();
  if (user) redirect(homePathFor(user));

  const { next, password } = await searchParams;

  return (
    <AuthShell>
      <div className="space-y-8">
        <div className="space-y-2">
          <h1 className="font-display text-5xl leading-none tracking-tight">Xush kelibsiz</h1>
          <p className="text-[15px] text-muted-foreground">
            O&apos;qituvchi yoki administrator hisobiga kiring.
          </p>
        </div>
        {password === "set" && (
          <p
            role="status"
            className="flex items-start gap-2.5 rounded-xl bg-success-soft px-3.5 py-3 text-sm text-success"
          >
            <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
            Parol o&apos;rnatildi. Endi yangi parol bilan kiring.
          </p>
        )}
        <LoginForm next={next} />
      </div>
    </AuthShell>
  );
}
