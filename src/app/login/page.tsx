import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser, homePathFor } from "@/lib/auth";
import { Notice } from "@/components/grafit";
import { AuthShell, AuthTitle } from "./auth-shell";
import { LoginForm } from "./login-form";

export const metadata: Metadata = {
  title: "Kirish — Sadikov Kamal",
  description: "Sadikov Kamal administratsiya paneliga kirish.",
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
      <div className="rise flex flex-col gap-6">
        <AuthTitle title="Panelga kirish">
          O&apos;qituvchi yoki administrator hisobi.
        </AuthTitle>
        {password === "set" && (
          <Notice tone="ok" title="Parol o'rnatildi">
            Endi yangi parol bilan kiring.
          </Notice>
        )}
        <LoginForm next={next} />
      </div>
    </AuthShell>
  );
}
