"use client";

import { use, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, CircleAlert, Clock, CreditCard, Landmark, Star } from "lucide-react";
import { formatPrice } from "@/lib/sales/price";
import type { Offer } from "@/lib/sales/shop";
import type { OrderResult } from "@/lib/sales/orders";
import { cn } from "@/lib/utils";
import { contents } from "../../courses-list";
import { askWriteAccess, PrimaryAction, useTelegram } from "../../telegram-provider";
import { invalidateTg, LoadScreen, StaleBanner, useTgJson, useTgPost } from "../../tg-load";
import { useBack } from "../../use-back";
import { Screen } from "../../tg-ui";

const TgMarkdown = dynamic(() => import("../../tg-markdown").then((m) => m.TgMarkdown), {
  loading: () => <div className="skel h-4 w-2/3" aria-hidden />,
});

type Method = Offer["methods"][number];
const METHODS: Record<Method, { label: string; hint: string; icon: React.ReactNode }> = {
  provider: { label: "Click / Payme", hint: "Darhol ochiladi", icon: <CreditCard /> },
  stars: { label: "Telegram Stars", hint: "Darhol ochiladi", icon: <Star /> },
  manual: { label: "Kartaga o'tkazma", hint: "Admin tasdiqlagach ochiladi", icon: <Landmark /> },
};

/** A course on sale: what's inside, promo code, price, payment. */
export default function OfferPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = use(params);
  const sp = use(searchParams);
  const [promo, setPromo] = useState(typeof sp.promo === "string" ? sp.promo : "");
  useBack("/tg/courses");
  const url = `/api/tg/shop/${id}${promo ? `?promo=${encodeURIComponent(promo)}` : ""}`;
  const { state, reload } = useTgJson<Offer>(url, { keepPrevious: true });
  if (state.kind !== "ok") return <LoadScreen state={state} reload={reload} skeleton="page" />;
  return (
    <>
      <OfferView
        offer={state.data}
        refreshing={!!state.refreshing}
        banner={<StaleBanner state={state} reload={reload} />}
        reload={reload}
        promo={promo}
        setPromo={setPromo}
      />
    </>
  );
}

function OfferView({
  offer: o,
  refreshing,
  banner,
  reload,
  promo,
  setPromo,
}: {
  offer: Offer;
  refreshing: boolean;
  banner: React.ReactNode;
  reload: () => Promise<void>;
  promo: string;
  setPromo: (code: string) => void;
}) {
  const router = useRouter();
  const post = useTgPost();
  const { webApp, haptic, tgFetch } = useTelegram();
  const [picked, setPicked] = useState<Method | null>(null);
  const [code, setCode] = useState(promo);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [paid, setPaid] = useState(false);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const method = picked && o.methods.includes(picked) ? picked : (o.methods[0] ?? null);
  const amount = method === "stars" ? o.price.stars : o.price.uzs;
  const currency = method === "stars" ? "XTR" : "UZS";
  const list = method === "stars" ? o.course.priceStars : o.course.priceUzs;
  const notForSale = !o.price.free && o.price.uzs === null;
  const applied = o.promo && !o.promo.error ? o.promo : null;

  function openCourse() {
    invalidateTg("/api/tg/student", "/api/tg/shop", "/api/tg/me");
    haptic("success");
    askWriteAccess(webApp);
    router.replace(`/tg/c/${o.course.id}`);
  }

  /** Telegram told us "paid"; the course opens when its webhook reaches the server. */
  async function waitForCourse() {
    setPaid(true);
    for (let i = 0; i < 12 && live.current; i++) {
      const res = await tgFetch(`/api/tg/shop/${o.course.id}`).catch(() => null);
      const next = res?.ok ? ((await res.json().catch(() => null)) as Offer | null) : null;
      if (!live.current) return;
      if (next?.enrolled) return openCourse();
      await new Promise((r) => setTimeout(r, 1500));
    }
  }

  async function buy() {
    if (busy) return;
    setBusy(true);
    setError(null);
    const res = await post<OrderResult>(`/api/tg/shop/${o.course.id}/order`, {
      method,
      promo: applied?.code ?? "",
    });
    if (!live.current) return;
    setBusy(false);
    if (!res.ok) {
      haptic("error");
      setError(res.error);
      if (res.status === 409) void reload();
      return;
    }
    if (res.data.status === "granted") return openCourse();
    if (res.data.status === "manual") {
      haptic("success");
      askWriteAccess(webApp);
      return void reload();
    }
    const { url } = res.data;
    try {
      if (!webApp?.openInvoice) throw new Error("no openInvoice");
      webApp.openInvoice(url, (status) => {
        if (!live.current) return;
        if (status === "paid" || status === "pending") void waitForCourse();
        else if (status === "failed") {
          haptic("error");
          setError("To'lov o'tmadi. Boshqa usulni sinab ko'ring.");
        }
      });
    } catch {
      window.open(url, "_blank", "noopener");
    }
  }

  return (
    <Screen className="gap-3.5">
      {banner}
      <header className="rise flex flex-col gap-1.5">
        <p className="subtle text-[12px]">
          {[o.course.program?.title, contents(o.counts)].filter(Boolean).join(" · ") || "Kurs"}
        </p>
        <h1 className="disp text-[26px] leading-[1.15] text-ink">{o.course.title}</h1>
        {o.course.outcome && (
          <p className="mt-1 text-[14px] leading-relaxed text-ink2">
            <span className="font-medium text-ink">Natija:</span> {o.course.outcome}
          </p>
        )}
        {o.requires.length > 0 && (
          <p className="text-[13px] leading-relaxed text-ink3">
            Avval o&apos;tiladi:{" "}
            {o.requires.map((r, i) => (
              <span key={r.id}>
                {i > 0 && ", "}
                <Link href={`/tg/shop/${r.id}`} className="acc inline-block py-1">
                  {r.title}
                </Link>
              </span>
            ))}{" "}
            (tavsiya)
          </p>
        )}
      </header>

      {o.enrolled ? (
        <div className="card rise d1 flex flex-col gap-3 p-4">
          <p role="status" className="flex items-center gap-2.5 text-[14px] text-ok">
            <Check className="size-4 shrink-0" aria-hidden />
            Bu kurs sizda ochiq.
          </p>
          <Link href={`/tg/c/${o.course.id}`} replace className="btn p lg w-full no-underline!">
            Kursga o&apos;tish
          </Link>
        </div>
      ) : (
        !notForSale && (
          <div className="card rise d1 flex items-baseline justify-between gap-3 p-4">
            <span className="muted text-[13px]">Narxi</span>
            <span className="flex flex-wrap items-baseline justify-end gap-x-2.5">
              {list !== null && list > 0 && list !== amount && (
                <s className="mono subtle text-[14px]">{formatPrice(list, currency)}</s>
              )}
              <span className="disp tnum text-[24px] leading-tight text-ink">
                {o.price.free ? "Bepul" : formatPrice(amount!, currency)}
              </span>
            </span>
          </div>
        )
      )}

      {o.course.descriptionMd && (
        <TgMarkdown source={o.course.descriptionMd} className="rise d2 text-[14px] [&_p]:my-1.5 [&.prose]:text-ink2" />
      )}
      {o.outline.length > 0 && (
        <section className="rise d2 flex flex-col gap-2" aria-labelledby="outline">
          <h2 id="outline" className="text-[15px] font-semibold text-ink">
            Kurs tarkibi
          </h2>
          <ol className="card overflow-hidden">
            {o.outline.map((c, i) => (
              <li key={i} className="flex gap-3 border-b border-line px-3.5 py-3 last:border-b-0">
                <span className="mono subtle w-5 shrink-0 text-[13px]">{i + 1}</span>
                <span className="min-w-0">
                  <span className="block text-[14px] font-medium text-ink">
                    {c.title}
                    {c.optional && <span className="chip ml-2 h-5 px-1.5 text-[11px] font-normal">Qo&apos;shimcha</span>}
                  </span>
                  {(c.outcome || c.stages.length > 0) && (
                    <span className="subtle block text-[12.5px]">{c.outcome || c.stages.join(" · ")}</span>
                  )}
                </span>
              </li>
            ))}
          </ol>
        </section>
      )}

      {!o.enrolled && (
        <>
          {o.pending && (
            <section className="rise d3 flex flex-col gap-2 rounded-[12px] border border-line2 bg-s2 p-4" aria-label="Buyurtma">
              <p className="flex items-center gap-2 text-[14px] font-medium text-ink">
                <Clock className="size-4 text-warn" aria-hidden />
                <span>
                  <span className="mono">№{o.pending.number}</span> buyurtma tasdiq kutmoqda
                </span>
              </p>
              <p className="muted text-[13px]">
                <span className="mono text-ink">{formatPrice(o.pending.amount, "UZS")}</span> o&apos;tkazing. To&apos;lov
                tasdiqlangach kurs ochiladi va sizga xabar keladi.
              </p>
              <p className="rounded-[10px] border border-line bg-s1 px-3 py-2.5 text-[14px] whitespace-pre-line text-ink select-text [overflow-wrap:anywhere]">
                {o.pending.instructions}
              </p>
            </section>
          )}

          <form
            className="rise d3 flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              setError(null);
              setPromo(code.trim());
            }}
          >
            <label htmlFor="offer-promo" className="text-[13px] font-medium text-ink">
              Promokod
            </label>
            <div className="flex gap-2">
              <input
                id="offer-promo"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                autoComplete="off"
                autoCapitalize="characters"
                maxLength={30}
                className="inp mono h-11 min-w-0 flex-1 text-[16px] uppercase"
              />
              <button type="submit" className="btn h-11" disabled={refreshing || code.trim() === promo}>
                {code.trim() || !promo ? "Qo'llash" : "Olib tashlash"}
              </button>
            </div>
            {o.promo && (
              <p
                role={o.promo.error ? "alert" : "status"}
                className={cn("text-[13px]", o.promo.error ? "text-err" : "text-ok")}
              >
                {o.promo.error ?? `${o.promo.code}: ${o.promo.percentOff}% chegirma qo'llandi.`}
              </p>
            )}
          </form>

          {o.methods.length > 0 && (
            <fieldset className="rise d4 flex flex-col gap-2" disabled={busy || paid}>
              <legend className="mb-2 text-[13px] font-medium text-ink">To&apos;lov usuli</legend>
              {o.methods.map((m) => (
                <label
                  key={m}
                  className={cn(
                    "card flex min-h-[56px] cursor-pointer items-center gap-3 px-3.5 py-2 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-acc-ink",
                    m === method && "border-acc bg-acc-soft"
                  )}
                >
                  <input
                    type="radio"
                    name="method"
                    className="sr-only"
                    checked={m === method}
                    onChange={() => setPicked(m)}
                  />
                  <span className="text-ink2 [&_svg]:size-[18px]" aria-hidden>
                    {METHODS[m].icon}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14px] font-medium text-ink">{METHODS[m].label}</span>
                    <span className="subtle block text-[12px]">{METHODS[m].hint}</span>
                  </span>
                  {m === method && <Check className="size-4 shrink-0 text-acc-ink" aria-hidden />}
                </label>
              ))}
            </fieldset>
          )}

          {(notForSale || (!o.price.free && o.methods.length === 0)) && (
            <p className="muted text-[13px]">
              {notForSale ? "Bu kurs faqat promokod bilan ochiladi." : "To'lov hozircha sozlanmagan."}
              {o.supportContact && ` Savollar uchun: ${o.supportContact}`}
            </p>
          )}

          {paid && (
            <p role="status" className="flex items-center gap-2.5 rounded-[10px] bg-ok-soft px-3 py-2.5 text-[13px] text-ok">
              <Check className="size-4 shrink-0" aria-hidden />
              To&apos;lov qabul qilindi. Kurs ochilmoqda, bot ham xabar yuboradi.
            </p>
          )}
          {error && (
            <p role="alert" className="shake flex items-center gap-2 text-[13px] text-err">
              <CircleAlert className="size-4 shrink-0" aria-hidden />
              {error}
            </p>
          )}
          {!paid && (o.price.free || method) && !(method === "manual" && o.pending?.amount === amount && !o.price.free) && (
            <PrimaryAction
              label={
                o.price.free
                  ? "Kursni ochish"
                  : method === "manual"
                    ? "Buyurtma berish"
                    : `To'lash · ${formatPrice(amount!, currency)}`
              }
              onClick={() => void buy()}
              busy={busy}
              disabled={refreshing}
            />
          )}
        </>
      )}
    </Screen>
  );
}
