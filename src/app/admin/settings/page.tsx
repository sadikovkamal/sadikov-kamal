import type { Metadata } from "next";
import { requireAdmin } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { PageHeader } from "../_components/page-header";
import { BotPanel, PasswordForm, PaymentForm, ProfileForm } from "./settings-ui";

export const metadata: Metadata = { title: "Sozlamalar — Admin" };

export default async function SettingsPage() {
  const user = await requireAdmin();
  const settings = await getSettings();
  return (
    <div className="flex flex-col gap-5">
      <PageHeader eyebrow="Boshqaruv" title="Sozlamalar" subtitle="To'lov qabul qilish va admin hisobi." />
      <div className="grid grid-cols-1 items-start gap-4 sm:gap-6 xl:grid-cols-2">
        <div className="flex flex-col gap-4 sm:gap-6">
          <PaymentForm
            initial={settings}
            provider={!!process.env.TELEGRAM_PAYMENT_PROVIDER_TOKEN}
          />
          <BotPanel />
        </div>
        <div className="flex flex-col gap-4 sm:gap-6">
          <ProfileForm
            initial={{
              fullName: user.fullName,
              email: user.email,
              telegramId: user.telegramId === null ? "" : String(user.telegramId),
            }}
          />
          <PasswordForm />
        </div>
      </div>
    </div>
  );
}
