import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { AUDIT_ACTIONS, listAudit, parseAuditCursor, type AuditRow } from "@/lib/admin/overview";
import { Button } from "@/components/ui/button";
import { PageHeader } from "../_components/page-header";

export const metadata: Metadata = {
  title: "Audit jurnali — Admin",
  description: "Kim, qachon, nimani o'zgartirgani.",
};

const PAGE = 50;
const SELECT = "h-8 rounded-lg border border-input bg-transparent px-2 text-sm";
const STATUS: Record<string, string> = {
  draft: "qoralama",
  published: "nashr",
  archived: "arxiv",
  submitted: "baholanmagan",
  graded: "baholangan",
  returned: "qaytarilgan",
};

function describe(r: AuditRow): string {
  const d = r.details;
  const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "—" : String(v));
  switch (r.action) {
    case "teacher.create":
      return `${str(d.fullName)} (${str(d.email)})`;
    case "teacher.block":
    case "teacher.unblock":
      return str(d.fullName);
    case "course.archive":
    case "course.status":
      return `${str(d.title)}: ${STATUS[str(d.from)] ?? str(d.from)} → ${STATUS[str(d.to)] ?? str(d.to)}`;
    case "submission.grade":
    case "submission.return": {
      const from = (d.from ?? {}) as Record<string, unknown>;
      const to = (d.to ?? {}) as Record<string, unknown>;
      return `ball ${str(from.score)} → ${str(to.score)}, ${STATUS[str(from.status)] ?? str(from.status)} → ${
        STATUS[str(to.status)] ?? str(to.status)
      }`;
    }
    default:
      return JSON.stringify(d);
  }
}

const fmt = new Intl.DateTimeFormat("uz-UZ", {
  timeZone: "Asia/Tashkent",
  dateStyle: "short",
  timeStyle: "short",
});

/** Who changed what (roadmap 8.1.3). Read-only, newest first, keyset paging. */
export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireRole("admin");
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

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Boshqaruv" title="Audit jurnali" subtitle="O'qituvchilar, kurslar va baholar bo'yicha o'zgarishlar tarixi." />

      <form method="get" className="flex items-center gap-2">
        <select name="action" defaultValue={validAction ?? ""} aria-label="Hodisa" className={SELECT}>
          <option value="">Barcha hodisalar</option>
          {Object.entries(AUDIT_ACTIONS).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
        <Button type="submit" size="sm" variant="outline">
          Filtrlash
        </Button>
        {(validAction || before) && (
          <Link href="/admin/audit" className="text-xs text-muted-foreground hover:text-foreground">
            Tozalash
          </Link>
        )}
      </form>

      <div className="rounded-2xl ring-1 ring-foreground/10 bg-card shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 font-mono text-[10.5px] tracking-[0.1em] text-muted-foreground uppercase">
              <tr className="border-b">
                <th className="text-left font-medium px-3 py-2 whitespace-nowrap">Vaqt</th>
                <th className="text-left font-medium px-3 py-2">Kim</th>
                <th className="text-left font-medium px-3 py-2">Hodisa</th>
                <th className="text-left font-medium px-3 py-2">Tafsilot</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-3 py-8 text-center text-muted-foreground">
                    Hozircha yozuv yo&apos;q
                  </td>
                </tr>
              )}
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="px-3 py-2.5 whitespace-nowrap font-mono tabular-nums text-xs text-muted-foreground">
                    {fmt.format(r.createdAt)}
                  </td>
                  <td className="px-3 py-2">{r.actorName ?? "—"}</td>
                  <td className="px-3 py-2.5 whitespace-nowrap">
                    <span className={`rounded-full px-2 py-0.5 text-xs ${actionTone(r.action)}`}>
                      {AUDIT_ACTIONS[r.action as keyof typeof AUDIT_ACTIONS] ?? r.action}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-muted-foreground">{describe(r)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {next && (
        <div className="flex justify-end">
          <Button size="sm" variant="outline" nativeButton={false} render={<Link href={next}>Keyingi sahifa →</Link>} />
        </div>
      )}
    </div>
  );
}

/** Pill colour per event family: blocks red, grading green, courses blue. */
function actionTone(action: string): string {
  if (action === "teacher.block" || action === "course.archive") return "bg-danger-soft text-destructive";
  if (action.startsWith("submission.")) return "bg-success-soft text-success";
  if (action.startsWith("course.")) return "bg-accent-brand-soft text-accent-brand";
  return "bg-gold-soft text-gold-strong";
}
