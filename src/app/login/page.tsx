import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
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
  if (user?.isAdmin) redirect("/admin");

  const { next, password } = await searchParams;

  return (
    <AuthShell>
      <div className="rise flex flex-col gap-6">
        <AuthTitle title="Panelga kirish">
          Administrator hisobi. O&apos;quvchi va ustozlar Telegram ilovasidan foydalanadi.
        </AuthTitle>
        {password === "changed" && (
          <Notice tone="ok" title="Parol o'zgartirildi">
            Endi yangi parol bilan kiring.
          </Notice>
        )}
        <LoginForm next={next} />
      </div>
    </AuthShell>
  );
}
