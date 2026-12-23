"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Panel, StatusChip } from "@/components/grafit";
import { useAction } from "@/components/use-action";
import { changePasswordAction, saveSettingsAction, setupBotAction, updateProfileAction } from "./_actions";

function Footer({ error, isPending, label }: { error: string | null; isPending: boolean; label: string }) {
  return (
    <>
      {error && (
        <p role="alert" className="text-[13px] text-err">
          {error}
        </p>
      )}
      <Button type="submit" className="self-start max-sm:h-11 max-sm:w-full" disabled={isPending}>
        {isPending ? "Saqlanmoqda…" : label}
      </Button>
    </>
  );
}

const HINT = "font-normal text-ink3";
const FORM = "flex flex-col gap-4 p-4 sm:p-5";

export function BotPanel() {
  const { error, isPending, run } = useAction();
  return (
    <Panel title="Telegram bot" className="rise d2">
      <form
        className={FORM}
        onSubmit={(e) => {
          e.preventDefault();
          run(setupBotAction, null, "Bot yangilandi");
        }}
      >
        <p className="text-[13.5px] text-ink2">
          Botning «/» buyruqlari, menyu tugmasi va tavsifini Telegram&apos;da yangilaydi. Platforma yangilangandan keyin bir
          marta bosing; qayta bosish zarar qilmaydi.
        </p>
        <Footer error={error} isPending={isPending} label="Botni yangilash" />
      </form>
    </Panel>
  );
}

export function PaymentForm({
  initial,
  provider,
}: {
  initial: { payment_instructions: string; support_contact: string };
  provider: boolean;
}) {
  const [s, setS] = useState(initial);
  const { error, isPending, run } = useAction();
  return (
    <Panel title="To'lov qabul qilish" className="rise d1">
      <form
        className={FORM}
        onSubmit={(e) => {
          e.preventDefault();
          run(() => saveSettingsAction(s), null, "Saqlandi");
        }}
      >
        <div className="flex items-start justify-between gap-3 rounded-[10px] border border-line p-3 text-[13.5px]">
          <span className="min-w-0">
            <span className="block font-medium text-ink">Click / Payme (Telegram ichida)</span>
            <span className="text-[12.5px] text-ink3">
              @BotFather&apos;dagi to&apos;lov tokeni serverga{" "}
              <span className="mono [overflow-wrap:anywhere]">TELEGRAM_PAYMENT_PROVIDER_TOKEN</span> nomi bilan
              qo&apos;yiladi.
            </span>
          </span>
          <StatusChip tone={provider ? "ok" : "neutral"}>{provider ? "Ulangan" : "Ulanmagan"}</StatusChip>
        </div>
        <label className="lbl" htmlFor="s-pay">
          Kartaga o&apos;tkazma yo&apos;riqnomasi
          <Textarea
            id="s-pay"
            rows={4}
            maxLength={1000}
            value={s.payment_instructions}
            onChange={(e) => setS({ ...s, payment_instructions: e.target.value })}
            placeholder={"Karta raqami, egasining ismi.\nChekni kimga yuborish kerakligi."}
          />
          <span className={HINT}>
            O&apos;quvchi buyurtma berganda ko&apos;radi. Bo&apos;sh bo&apos;lsa, bu usul taklif qilinmaydi.
          </span>
        </label>
        <label className="lbl" htmlFor="s-sup">
          To&apos;lov savollari uchun aloqa
          <Input
            id="s-sup"
            maxLength={200}
            value={s.support_contact}
            onChange={(e) => setS({ ...s, support_contact: e.target.value })}
            placeholder="@username yoki telefon"
            className="max-sm:h-11"
          />
          <span className={HINT}>
            Botning <span className="mono">/paysupport</span> javobida chiqadi (Telegram talabi).
          </span>
        </label>
        <Footer error={error} isPending={isPending} label="Saqlash" />
      </form>
    </Panel>
  );
}

export function ProfileForm({ initial }: { initial: { fullName: string; email: string; telegramId: string } }) {
  const [s, setS] = useState(initial);
  const { error, isPending, run } = useAction();
  const field = (k: keyof typeof initial) => ({
    id: `a-${k}`,
    value: s[k],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setS({ ...s, [k]: e.target.value }),
    className: "max-sm:h-11",
  });
  return (
    <Panel title="Admin hisobi" className="rise d2">
      <form
        className={FORM}
        onSubmit={(e) => {
          e.preventDefault();
          run(() => updateProfileAction(s), null, "Saqlandi");
        }}
      >
        <label className="lbl" htmlFor="a-fullName">
          Ism
          <Input {...field("fullName")} required maxLength={100} autoComplete="name" />
        </label>
        <label className="lbl" htmlFor="a-email">
          Email (kirish uchun)
          <Input {...field("email")} type="email" required autoComplete="email" />
        </label>
        <label className="lbl" htmlFor="a-telegramId">
          Telegram ID
          <Input {...field("telegramId")} inputMode="numeric" placeholder="123456789" />
          <span className={HINT}>
            Yangi buyurtma va ustoz haqida bot shu hisobga yozadi. Botga avval /start yuboring. ID raqamni
            @userinfobot ko&apos;rsatadi.
          </span>
        </label>
        <Footer error={error} isPending={isPending} label="Saqlash" />
      </form>
    </Panel>
  );
}

export function PasswordForm() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const { error, isPending, run } = useAction();
  return (
    <Panel title="Parol" className="rise d3">
      <form
        className={FORM}
        onSubmit={(e) => {
          e.preventDefault();
          run(() => changePasswordAction({ current, next }));
        }}
      >
        <label className="lbl" htmlFor="pw-current">
          Joriy parol
          <Input
            id="pw-current"
            type="password"
            required
            autoComplete="current-password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            className="max-sm:h-11"
          />
        </label>
        <label className="lbl" htmlFor="pw-next">
          Yangi parol
          <Input
            id="pw-next"
            type="password"
            required
            minLength={12}
            autoComplete="new-password"
            value={next}
            onChange={(e) => setNext(e.target.value)}
            className="max-sm:h-11"
          />
          <span className={HINT}>Kamida 12 belgi. Saqlangach qaytadan kirasiz.</span>
        </label>
        <Footer error={error} isPending={isPending} label="Parolni almashtirish" />
      </form>
    </Panel>
  );
}
