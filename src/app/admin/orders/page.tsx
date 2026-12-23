import type { Metadata } from "next";
import Link from "next/link";
import { Receipt } from "lucide-react";
import { getOwnerScope } from "@/lib/auth/scope";
import { listOrders, ORDER_PAGE_SIZE, salesSummary, type OrderFilter } from "@/lib/sales/orders";
import { formatPrice, METHOD_LABEL } from "@/lib/sales/price";
import { getSettings } from "@/lib/settings";
import { formatCount, formatDateTime } from "@/lib/utils";
import { EmptyState, Metric, Notice, StatusChip, type Tone } from "@/components/grafit";
import { PageHeader } from "../_components/page-header";
import { OrderActions } from "./order-actions";

export const metadata: Metadata = { title: "Buyurtmalar — Admin" };

const FILTERS: [OrderFilter, string][] = [
  ["waiting", "Tasdiq kutmoqda"],
  ["paid", "To'langan"],
  ["closed", "Bekor / qaytarilgan"],
  ["all", "Hammasi"],
];

const STATUS: Record<string, { tone: Tone; text: string }> = {
  pending: { tone: "warn", text: "To'lov kutilmoqda" },
  paid: { tone: "ok", text: "To'langan" },
  cancelled: { tone: "neutral", text: "Bekor qilingan" },
  refunded: { tone: "err", text: "Qaytarilgan" },
};

/** Course sales: card transfers to confirm first, then every order. */
export default async function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { ownerId } = await getOwnerScope();
  const sp = await searchParams;
  const filter = FILTERS.find(([k]) => k === sp.status)?.[0] ?? "waiting";
  const page = Math.min(Math.max(Number.parseInt(String(sp.page ?? "1"), 10) || 1, 1), 100_000);
  const [{ rows, total }, sum, settings] = await Promise.all([
    listOrders(ownerId, filter, page),
    salesSummary(ownerId),
    getSettings(),
  ]);
  const pages = Math.max(1, Math.ceil(total / ORDER_PAGE_SIZE));
  const href = (p: number) => `/admin/orders?status=${filter}&page=${p}`;
  const noWay = !settings.payment_instructions && !process.env.TELEGRAM_PAYMENT_PROVIDER_TOKEN;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        eyebrow="Sotuv"
        title="Buyurtmalar"
        subtitle="Kurslar Telegram ilovada sotiladi. Kartaga o'tkazmalarni shu yerda tasdiqlaysiz, qolganlari o'zi ochiladi."
      />

      {noWay && (
        <Notice tone="warn" title="So'mda to'lov qabul qilinmayapti">
          <Link href="/admin/settings">Sozlamalar</Link>da karta rekvizitlarini kiriting yoki serverga
          Click/Payme tokenini qo&apos;shing. Hozircha faqat Stars narxi qo&apos;yilgan kurslar sotiladi.
        </Notice>
      )}

      <section aria-label="Sotuv ko'rsatkichlari" className="rise d1 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Metric label="Tasdiq kutmoqda" value={formatCount(sum.waiting)} />
        <Metric label="Sotildi · 30 kun" value={formatCount(sum.sold30)} />
        <Metric
          label="Tushum · 30 kun"
          value={<span className="text-[22px] sm:text-[26px]">{formatPrice(sum.uzs30, "UZS")}</span>}
          foot={sum.stars30 > 0 ? formatPrice(sum.stars30, "XTR") : undefined}
        />
        <Metric label="Bepul berildi · 30 kun" value={formatCount(sum.given30)} />
      </section>

      <div className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0">
        <nav aria-label="Holat bo'yicha" className="seg max-w-none overflow-visible">
          {FILTERS.map(([key, label]) => (
            <Link
              key={key}
              href={`/admin/orders?status=${key}`}
              aria-current={filter === key ? "page" : undefined}
              className="max-sm:h-10! max-sm:px-3.5!"
            >
              {label}
            </Link>
          ))}
        </nav>
      </div>

      {rows.length === 0 ? (
        <div className="card">
          <EmptyState icon={<Receipt />} title={filter === "waiting" ? "Tasdiq kutayotgan buyurtma yo'q" : "Buyurtma yo'q"}>
            {filter === "waiting" && "Kartaga o'tkazma bilan buyurtma tushsa, bot sizga xabar beradi."}
          </EmptyState>
        </div>
      ) : (
        <ul className="card rise d2 overflow-hidden">
          {rows.map((o) => {
            const st = STATUS[o.status]!;
            return (
              <li
                key={o.id}
                className="flex flex-col gap-3 border-b border-line px-4 py-3.5 text-[13.5px] last:border-b-0 sm:flex-row sm:items-center"
              >
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="mono text-[12.5px] text-ink3">№{o.number}</span>
                    {o.inGroup ? (
                      <Link href={`/admin/students/${o.studentId}`} className="font-medium text-ink no-underline! hover:text-acc-ink">
                        {o.studentName}
                      </Link>
                    ) : (
                      <span className="font-medium text-ink">{o.studentName}</span>
                    )}
                    <span className="mono text-[12px] text-ink3">{o.tgUsername ? `@${o.tgUsername}` : o.telegramId}</span>
                    <StatusChip tone={st.tone}>{st.text}</StatusChip>
                  </p>
                  <p className="text-[12.5px] text-ink2">
                    <Link href={`/admin/courses/${o.courseId}`}>{o.courseTitle}</Link>
                    <span className="text-ink3">
                      {" "}
                      · {METHOD_LABEL[o.method]} · {formatDateTime(o.paidAt ?? o.createdAt)}
                      {o.promo && (
                        <>
                          {" "}
                          · <span className="mono">{o.promo}</span>
                        </>
                      )}
                    </span>
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3 sm:justify-end">
                  <span className="mono font-medium whitespace-nowrap text-ink">
                    {o.amount !== o.listAmount && (
                      <s className="mr-2 font-normal text-ink3">{formatPrice(o.listAmount, o.currency)}</s>
                    )}
                    {formatPrice(o.amount, o.currency)}
                  </span>
                  <OrderActions id={o.id} number={o.number} status={o.status} method={o.method} />
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {pages > 1 && (
        <nav aria-label="Sahifalar" className="flex items-center justify-between text-[13px]">
          {page > 1 ? <Link href={href(page - 1)}>← Oldingi</Link> : <span />}
          <span className="mono text-ink3">
            {page} / {pages}
          </span>
          {page < pages ? <Link href={href(page + 1)}>Keyingi →</Link> : <span />}
        </nav>
      )}
    </div>
  );
}
