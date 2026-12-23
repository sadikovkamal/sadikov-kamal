import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { AUDIT_ACTIONS, listAudit, parseAuditCursor, type AuditRow } from "@/lib/admin/overview";
import { ArrowRight, Filter, History, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, StatusChip, TableScroll, type Tone } from "@/components/grafit";
import { formatPrice } from "@/lib/sales/price";
import { PageHeader } from "../_components/page-header";

export const metadata: Metadata = {
  title: "Audit jurnali — Admin",
  description: "Kim, qachon, nimani o'zgartirgani.",
};

const PAGE = 50;
const STATUS: Record<string, string> = {
  draft: "qoralama",
  published: "nashr",
  archived: "arxiv",
  submitted: "baholanmagan",
  graded: "baholangan",
  returned: "qaytarilgan",
};

const FIELD: Record<string, string> = {
  fullName: "ism",
  email: "email",
  telegramId: "Telegram ID",
};

function describe(r: AuditRow): string {
  const d = r.details;
  const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "—" : String(v));
  switch (r.action) {
    case "teacher.create":
      return `${str(d.fullName)} (${str(d.email)})`;
    case "teacher.block":
    case "teacher.unblock":
    case "teacher.reset_password":
    case "view_as.start":
      return str(d.fullName);
    case "teacher.update": {
      const changes = (d.changes ?? {}) as Record<string, { old?: unknown; new?: unknown }>;
      const parts = Object.entries(changes).map(
        ([field, c]) => `${FIELD[field] ?? field}: ${str(c?.old)} → ${str(c?.new)}`
      );
      return `${str(d.fullName)} — ${parts.join("; ")}`;
    }
    case "test.regrade":
      return `${str(d.submissions)} ta javob qayta baholandi`;
    // export (temporary) — see src/lib/export/config.ts
    case "export.problems":
      return `${str(d.owner)} · ${str(d.filter)}: ${str(d.problems)} ta masala, ${str(d.parts)} ta ZIP`;
    case "export.part":
      return `${str(d.owner)} · ${str(d.filter)}: ${str(d.file)} (${str(d.from)}–${str(d.to)}), ${str(d.problems)} ta masala, ${str(d.images)} ta rasm`;
    case "export.taxonomy":
      return `${str(d.owner)}: ${str(d.topics)} mavzu, ${str(d.sources)} manba, ${str(d.ageCategories)} yosh, ${str(d.methods)} metod`;
    case "export.tests":
      return `${str(d.owner)}: ${str(d.tests)} ta test`;
    case "taxonomy.delete": {
      const kind = { topics: "mavzular", sources: "manbalar", age_categories: "yosh toifalari" }[str(d.kind)] ?? str(d.kind);
      const mode = { lift: "faqat tugun (bolalari yuqoriga)", branch: "ichidagilari bilan", all: "hammasi" }[str(d.mode)] ?? str(d.mode);
      return `${kind} · ${mode}: ${str(d.nodes)} ta tugun o'chirildi, ${str(d.problems)} ta masala va ${str(d.tests)} ta test bog'lanishi uzildi`;
    }
    case "import.undo":
      return `${str(d.kind)} · ${str(d.filename)}: ${str(d.deleted)} ta o'chirildi, ${str(d.kept)} ta qoldi`;
    case "course.archive":
    case "course.status":
      return `${str(d.title)}: ${STATUS[str(d.from)] ?? str(d.from)} → ${STATUS[str(d.to)] ?? str(d.to)}`;
    case "submission.grade":
    case "submission.return": {
      const from = (d.from ?? {}) as Record<string, unknown>;
      const to = (d.to ?? {}) as Record<string, unknown>;
      return `${d.student ? `${str(d.student)} (ustoz: ${str(d.mentor)}): ` : ""}ball ${str(from.score)} → ${str(to.score)}, ${STATUS[str(from.status)] ?? str(from.status)} → ${
        STATUS[str(to.status)] ?? str(to.status)
      }`;
    }
    case "mentor.set":
      return `${str(d.student)} · ${str(d.course)}: ${str(d.mentor)} (${str(d.mentorTelegramId)})`;
    case "order.confirm":
    case "order.cancel":
    case "order.refund":
      return `№${str(d.number)}: ${formatPrice(Number(d.amount), d.currency === "XTR" ? "XTR" : "UZS")}`;
    case "promo.create":
      return `${str(d.code)}: ${str(d.percentOff)}%, ${d.maxUses == null ? "cheksiz" : `${str(d.maxUses)} marta`}`;
    case "exam.published":
    case "exam.draft":
    case "exam.archived":
    case "exam.delete":
      return str(d.title);
    case "bank.publish":
    case "bank.hide":
      return `${str(d.count)} ta`;
    case "promo.disable":
    case "promo.enable":
      return str(d.code);
    case "account.update": {
      const from = (d.from ?? {}) as Record<string, unknown>;
      const to = (d.to ?? {}) as Record<string, unknown>;
      const parts = Object.keys(FIELD)
        .filter((k) => str(from[k]) !== str(to[k]))
        .map((k) => `${FIELD[k]}: ${str(from[k])} → ${str(to[k])}`);
      return parts.join("; ") || "o'zgarish yo'q";
    }
    case "account.password":
      return "Barcha sessiyalar yopildi";
    case "platform.single_admin":
      return `${str(d.disabledAccounts)} ta hisob o'chirildi, ${str(d.movedProblems)} ta masala adminga o'tdi`;
    default:
      return JSON.stringify(d);
  }
}

const PARTS = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Tashkent",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** "04.12.2026 · 12:41" in Tashkent time. */
function fmtTime(d: Date): { date: string; time: string } {
  const p = Object.fromEntries(PARTS.formatToParts(d).map((x) => [x.type, x.value]));
  return { date: `${p.day}.${p.month}.${p.year}`, time: `${p.hour}:${p.minute}` };
}

const TONE: Record<string, Tone> = {
  "teacher.create": "acc",
  "teacher.block": "err",
  "teacher.unblock": "ok",
  "course.archive": "warn",
  "course.status": "info",
  "order.confirm": "ok",
  "order.cancel": "warn",
  "order.refund": "err",
  "mentor.set": "acc",
  "submission.grade": "ok",
  "submission.return": "warn",
};

function ActionChip({ action }: { action: string }) {
  const label = AUDIT_ACTIONS[action as keyof typeof AUDIT_ACTIONS] ?? action;
  return (
    <StatusChip tone={TONE[action] ?? "neutral"} dot={false} className="max-w-full">
      <span className="truncate">{label}</span>
    </StatusChip>
  );
}

/** Who changed what (roadmap 8.1.3). Read-only, newest first, keyset paging. */
export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireAdmin();
  const sp = await searchParams;
  const one = (k: string) => {
    const v = sp[k];
    return (Array.isArray(v) ? v[0] : v)?.trim() || undefined;
  };
  const action = one("action");
  const validAction = action && action in AUDIT_ACTIONS ? action : undefined;
  // Bad cursor → ignored (first page).
  const before = parseAuditCursor(one("before")) ? one("before") : undefined;
  const rows = await listAudit({ action: validAction, cursor: before, limit: PAGE });
  const last = rows.at(-1);
  const next =
    rows.length === PAGE && last
      ? `/admin/audit?${new URLSearchParams({
          ...(validAction ? { action: validAction } : {}),
          before: last.cursor,
        })}`
      : null;

  const filtered = Boolean(validAction || before);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        eyebrow="Boshqaruv"
        title="Audit jurnali"
        subtitle="Sotuv, kurs, baho va hisobdagi o'zgarishlar. Vaqt: Toshkent."
      />

      <form
        method="get"
        role="search"
        aria-label="Jurnal filtri"
        className="rise d1 flex flex-wrap items-center gap-2"
      >
        <select
          name="action"
          defaultValue={validAction ?? ""}
          aria-label="Hodisa"
          className="inp h-11 min-w-0 flex-1 text-base sm:h-9 sm:w-64 sm:flex-none md:text-sm"
        >
          <option value="">Barcha hodisalar</option>
          {Object.entries(AUDIT_ACTIONS).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
        <Button type="submit" variant="outline" className="h-11 sm:h-9">
          <Filter data-icon="inline-start" />
          Filtrlash
        </Button>
        {filtered && (
          <Button
            variant="ghost"
            className="h-11 sm:h-9"
            nativeButton={false}
            render={<Link href="/admin/audit" />}
          >
            <X data-icon="inline-start" />
            Tozalash
          </Button>
        )}
      </form>

      {rows.length === 0 ? (
        <div className="card rise d2">
          <EmptyState
            icon={<History />}
            title={filtered ? "Bu filtr bo'yicha yozuv yo'q" : "Hozircha yozuv yo'q"}
            actions={
              filtered && (
                <Button variant="outline" size="sm" nativeButton={false} render={<Link href="/admin/audit" />}>
                  Filtrlarni tozalash
                </Button>
              )
            }
          >
            Kurs, buyurtma yoki baho o&apos;zgarganda yozuv shu yerda paydo bo&apos;ladi.
          </EmptyState>
        </div>
      ) : (
        <>
          {/* ≥640: table */}
          <div className="card rise d2 hidden overflow-hidden sm:block">
            <TableScroll>
              <table className="tbl min-w-[720px]">
                <thead>
                  <tr>
                    <th scope="col" className="w-[150px]">Vaqt</th>
                    <th scope="col">Kim</th>
                    <th scope="col">Hodisa</th>
                    <th scope="col">Tafsilot</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const t = fmtTime(r.createdAt);
                    return (
                      <tr key={r.id}>
                        <td className="mono muted whitespace-nowrap text-[12.5px]">
                          <time dateTime={r.createdAt.toISOString()}>
                            {t.date} <span className="text-ink3">·</span> {t.time}
                          </time>
                        </td>
                        <td className="whitespace-nowrap text-ink">{r.actorName ?? (typeof r.details.mentor === "string" ? r.details.mentor : "—")}</td>
                        <td>
                          <span className="flex flex-col items-start gap-1">
                            <ActionChip action={r.action} />
                            <span className="mono text-[11px] text-ink3">{r.action}</span>
                          </span>
                        </td>
                        <td className="text-ink2 break-words">{describe(r)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </TableScroll>
          </div>

          {/* ≤640: stacked cards */}
          <ul className="rise d2 flex flex-col gap-2 sm:hidden">
            {rows.map((r) => {
              const t = fmtTime(r.createdAt);
              return (
                <li key={r.id} className="card flex flex-col gap-2 p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <ActionChip action={r.action} />
                    <time dateTime={r.createdAt.toISOString()} className="mono subtle shrink-0 text-[11.5px]">
                      {t.date} · {t.time}
                    </time>
                  </div>
                  <p className="text-[13.5px] text-ink break-words">{describe(r)}</p>
                  <p className="subtle text-[12px]">
                    {r.actorName ?? (typeof r.details.mentor === "string" ? r.details.mentor : "—")} · <span className="mono">{r.action}</span>
                  </p>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {next && (
        <div className="flex justify-end">
          <Button
            variant="outline"
            className="h-11 w-full sm:h-[30px] sm:w-auto"
            size="sm"
            nativeButton={false}
            render={<Link href={next} />}
          >
            Keyingi sahifa
            <ArrowRight data-icon="inline-end" />
          </Button>
        </div>
      )}
    </div>
  );
}
