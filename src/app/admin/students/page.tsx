import type { Metadata } from "next";
import Link from "next/link";
import { Search, Users } from "lucide-react";
import { getOwnerScope } from "@/lib/auth/scope";
import {
  inviteUrl,
  listActiveInvites,
  listStudentRequests,
  listStudents,
  type StudentRow,
} from "@/lib/students/queries";
import { formatDate } from "@/lib/utils";
import { EmptyState, Notice, StatusChip, TableScroll, type Tone } from "@/components/grafit";
import { PageHeader } from "../_components/page-header";
import {
  AddStudentButton,
  CreateInviteButton,
  InviteRowActions,
  RequestRowActions,
  StudentRowActions,
} from "./student-dialogs";

export const metadata: Metadata = {
  title: "O'quvchilar — Admin",
  description: "O'quvchilar ro'yxati va taklif havolalari.",
};

type BotState = "active" | "unopened" | "blocked";

const BOT: Record<BotState, { tone: Tone; label: string }> = {
  active: { tone: "ok", label: "Faol" },
  unopened: { tone: "warn", label: "Botni ochmagan" },
  blocked: { tone: "err", label: "Botni bloklagan" },
};

function botState(s: StudentRow): BotState {
  return s.botBlockedAt ? "blocked" : !s.botStartedAt ? "unopened" : "active";
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "?";
}

const FILTERS: Array<{ key: "all" | BotState; label: string }> = [
  { key: "all", label: "Hammasi" },
  { key: "active", label: "Faol" },
  { key: "unopened", label: "Botni ochmagan" },
  { key: "blocked", label: "Botni bloklagan" },
];

export default async function StudentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { ownerId, readOnly } = await getOwnerScope();
  const [students, requests, invites, sp] = await Promise.all([
    listStudents(ownerId),
    listStudentRequests(ownerId),
    listActiveInvites(ownerId),
    searchParams,
  ]);
  const one = (k: string) => {
    const v = sp[k];
    return (Array.isArray(v) ? v[0] : v)?.trim() || "";
  };
  const q = one("q");
  const botParam = one("bot");
  const bot: "all" | BotState =
    botParam === "active" || botParam === "unopened" || botParam === "blocked" ? botParam : "all";

  const canInvite = inviteUrl("x") !== null;
  const unreachable = students.filter((s) => botState(s) !== "active").length;

  const counts = { all: students.length, active: 0, unopened: 0, blocked: 0 };
  for (const s of students) counts[botState(s)]++;

  const needle = q.toLowerCase().replace(/^@/, "");
  const shown = students.filter(
    (s) =>
      (bot === "all" || botState(s) === bot) &&
      (!needle ||
        s.fullName.toLowerCase().includes(needle) ||
        String(s.telegramId).includes(needle) ||
        (s.tgUsername ?? "").toLowerCase().includes(needle))
  );

  const PAGE_SIZE = 100;
  const pages = Math.max(1, Math.ceil(shown.length / PAGE_SIZE));
  const pageRaw = Number.parseInt(one("page"), 10);
  const page = Number.isFinite(pageRaw) ? Math.min(pages, Math.max(1, pageRaw)) : 1;
  const visible = shown.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const pageHref = (n: number) => {
    const p = new URLSearchParams();
    if (q) p.set("q", q);
    if (bot !== "all") p.set("bot", bot);
    if (n > 1) p.set("page", String(n));
    const s = p.toString();
    return s ? `/admin/students?${s}` : "/admin/students";
  };

  const hrefFor = (key: "all" | BotState) => {
    const p = new URLSearchParams();
    if (q) p.set("q", q);
    if (key !== "all") p.set("bot", key);
    const s = p.toString();
    return s ? `/admin/students?${s}` : "/admin/students";
  };

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        eyebrow="Kontent"
        title="O'quvchilar"
        subtitle="O'quvchilar Telegram Mini App orqali o'qiydi. Ism-familiyani siz kiritasiz."
        actions={
          !readOnly && (
            <>
              {canInvite && <CreateInviteButton />}
              <AddStudentButton />
            </>
          )
        }
      />

      {unreachable > 0 && (
        <Notice
          tone="warn"
          className="rise d1"
          title={`${unreachable} ta o'quvchiga bot xabari yetib bormaydi`}
        >
          Ular botni hali ochmagan yoki bloklagan. Ularga taklif havolasini yuboring — havola
          orqali ilovani ochgach, xabarlar kela boshlaydi.
        </Notice>
      )}

      {students.length > 0 && (
        <div className="rise d1 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <form method="get" role="search" className="relative sm:w-72">
            {bot !== "all" && <input type="hidden" name="bot" value={bot} />}
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink3"
              aria-hidden
            />
            <input
              type="search"
              name="q"
              defaultValue={q}
              aria-label="O'quvchi qidirish"
              placeholder="Ism, Telegram ID yoki @username…"
              className="inp h-11 pl-9 text-base sm:h-9 md:text-sm"
            />
          </form>
          <nav aria-label="Bot holati" className="seg self-start [&>a]:h-10 sm:[&>a]:h-7">
            {FILTERS.map((f) => (
              <Link
                key={f.key}
                href={hrefFor(f.key)}
                aria-current={bot === f.key ? "page" : undefined}
                className="no-underline!"
              >
                {f.label}
                <span className="mono text-[11px] text-ink3">{counts[f.key]}</span>
              </Link>
            ))}
          </nav>
        </div>
      )}

      {students.length === 0 ? (
        <div className="card rise d2">
          <EmptyState
            icon={<Users />}
            title="Hali o'quvchi yo'q"
          >
            Telegram ID orqali qo&apos;shing yoki taklif havolasini yuboring — havolani ochgan
            o&apos;quvchi ro&apos;yxatga o&apos;zi qo&apos;shiladi.
          </EmptyState>
        </div>
      ) : shown.length === 0 ? (
        <div className="card rise d2 flex items-center gap-3 p-4">
          <span className="math subtle text-[22px]" aria-hidden>
            ∅
          </span>
          <p className="min-w-0 flex-1 text-[13.5px] text-ink">
            {q ? <>«{q}» bo&apos;yicha o&apos;quvchi topilmadi</> : "Bu holatda o'quvchi yo'q"}
          </p>
          <Link href="/admin/students" className="btn sm g h-11 sm:h-[30px]">
            Filtrlarni tozalash
          </Link>
        </div>
      ) : (
        <>
          {/* ≥640: table */}
          <div className="card rise d2 hidden overflow-hidden sm:block">
            <TableScroll>
              <table className="tbl min-w-[640px]">
                <thead>
                  <tr>
                    <th scope="col">Ism</th>
                    <th scope="col">Telegram</th>
                    <th scope="col">Bot</th>
                    <th scope="col">Qo&apos;shilgan</th>
                    <th scope="col">
                      <span className="sr-only">Amallar</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((s) => {
                    const st = BOT[botState(s)];
                    return (
                      <tr key={s.id}>
                        <td>
                          <span className="flex items-center gap-2.5">
                            <span className="av" aria-hidden>
                              {initials(s.fullName)}
                            </span>
                            <Link
                              href={`/admin/students/${s.id}`}
                              className="font-medium text-ink hover:text-acc-ink"
                            >
                              {s.fullName}
                            </Link>
                          </span>
                        </td>
                        <td className="whitespace-nowrap">
                          <span className="mono text-[12.5px] text-ink2">{s.telegramId}</span>
                          {s.tgUsername && (
                            <span className="subtle ml-2 text-[12.5px]">@{s.tgUsername}</span>
                          )}
                        </td>
                        <td>
                          <StatusChip tone={st.tone}>{st.label}</StatusChip>
                        </td>
                        <td className="mono muted whitespace-nowrap text-[12.5px]">
                          {formatDate(s.createdAt)}
                        </td>
                        <td className="py-1.5 text-right">
                          {!readOnly && (
                            <StudentRowActions student={{ id: s.id, fullName: s.fullName }} />
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </TableScroll>
          </div>

          {/* ≤640: stacked cards */}
          <ul className="rise d2 flex flex-col gap-2 sm:hidden">
            {visible.map((s) => {
              const st = BOT[botState(s)];
              return (
                <li key={s.id} className="card flex flex-col gap-3 p-3.5">
                  <div className="flex items-center gap-3">
                    <span className="av size-9 text-[12px]" aria-hidden>
                      {initials(s.fullName)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <Link
                        href={`/admin/students/${s.id}`}
                        className="block truncate text-[14px] font-medium text-ink"
                      >
                        {s.fullName}
                      </Link>
                      <p className="subtle truncate text-[12px]">
                        <span className="mono">{s.telegramId}</span>
                        {s.tgUsername && ` · @${s.tgUsername}`}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <StatusChip tone={st.tone}>{st.label}</StatusChip>
                    <span className="mono subtle text-[11.5px]">{formatDate(s.createdAt)}</span>
                  </div>
                  {!readOnly && (
                    <div className="border-t border-line pt-2">
                      <StudentRowActions student={{ id: s.id, fullName: s.fullName }} />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>

          {pages > 1 && (
            <nav
              aria-label="Sahifalar"
              className="flex items-center justify-between gap-3 text-[12.5px] text-ink3"
            >
              <span className="mono">
                {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, shown.length)} /{" "}
                {shown.length}
              </span>
              <span className="flex gap-2">
                {page > 1 && (
                  <Link href={pageHref(page - 1)} className="btn sm max-sm:h-11">
                    Oldingi
                  </Link>
                )}
                {page < pages && (
                  <Link href={pageHref(page + 1)} className="btn sm max-sm:h-11">
                    Keyingi
                  </Link>
                )}
              </span>
            </nav>
          )}
        </>
      )}

      {requests.length > 0 && (
        <section aria-labelledby="requests-h" className="card rise d3 flex flex-col">
          <div className="flex min-h-12 flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
            <h2 id="requests-h" className="cap">
              Tasdiq kutilmoqda
            </h2>
            <span className="mono subtle text-[12px]">{requests.length} ta</span>
          </div>
          <p className="muted border-b border-line px-4 py-2.5 text-[12.5px]">
            O&apos;quvchi Mini App&apos;da tasdiqlagach ro&apos;yxatga qo&apos;shiladi.
          </p>
          <ul className="divide-y divide-line">
            {requests.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13.5px] font-medium text-ink">
                    {r.fullName}
                  </span>
                  <span className="mono subtle text-[12px]">
                    {r.telegramId} · {formatDate(r.createdAt)}
                  </span>
                </span>
                {!readOnly && <RequestRowActions id={r.id} fullName={r.fullName} />}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="invites-h" className="card rise d3 flex flex-col">
        <div className="flex min-h-12 flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
          <h2 id="invites-h" className="cap">
            Taklif havolalari
          </h2>
          {canInvite && invites.length > 0 && (
            <span className="mono subtle text-[12px]">{invites.length} ta faol</span>
          )}
        </div>
        {!canInvite ? (
          <p className="muted px-4 py-4 text-[13px]">
            Havola yaratish uchun serverda <span className="mono text-ink">TELEGRAM_BOT_USERNAME</span>{" "}
            sozlanishi kerak.
          </p>
        ) : invites.length === 0 ? (
          <p className="muted px-4 py-4 text-[13px]">
            Faol havola yo&apos;q. Havolani bosgan o&apos;quvchi ro&apos;yxatingizga avtomatik
            qo&apos;shiladi.
          </p>
        ) : (
          <ul className="divide-y divide-line">
            {invites.map((inv) => {
              const pct = inv.maxUses > 0 ? Math.round((inv.useCount / inv.maxUses) * 100) : 0;
              return (
                <li key={inv.id} className="flex flex-col gap-2.5 px-4 py-3">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[12.5px]">
                    <span className="subtle">
                      <span className="mono text-ink2">{formatDate(inv.expiresAt)}</span> gacha ·{" "}
                      <span className="mono text-ink2">
                        {inv.useCount}/{inv.maxUses}
                      </span>{" "}
                      ishlatilgan
                    </span>
                    <span
                      className="bar w-20"
                      role="img"
                      aria-label={`${pct}% ishlatilgan`}
                    >
                      <i style={{ width: `${Math.max(pct, 2)}%` }} />
                    </span>
                  </div>
                  {!readOnly && <InviteRowActions id={inv.id} url={inviteUrl(inv.token)!} />}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
