import type { Metadata } from "next";
import { Ticket } from "lucide-react";
import { getOwnerScope } from "@/lib/auth/scope";
import { listCourses } from "@/lib/courses/queries";
import { courseLink } from "@/lib/sales/links";
import { listPromos } from "@/lib/sales/promo";
import { promoProblem } from "@/lib/sales/shop";
import { formatDateTime } from "@/lib/utils";
import { CopyField } from "@/components/copy-button";
import { EmptyState, Panel, StatusChip } from "@/components/grafit";
import { PageHeader } from "../_components/page-header";
import { PromoForm, PromoToggle } from "./promo-ui";

export const metadata: Metadata = { title: "Promokodlar — Admin" };

/** Promo codes: 100% opens the course for free, less is a discount. */
export default async function PromoCodesPage() {
  const { ownerId } = await getOwnerScope();
  const [promos, courses] = await Promise.all([listPromos(), listCourses(ownerId)]);
  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        eyebrow="Sotuv"
        title="Promokodlar"
        subtitle="100% — kurs bepul ochiladi, kamrog'i — chegirma. O'quvchi kodni ilovada yozadi yoki havolasini ochadi."
      />
      <div className="grid grid-cols-1 gap-4 sm:gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Panel title="Kodlar" className="rise d1 max-xl:order-2">
          {promos.length === 0 ? (
            <EmptyState icon={<Ticket />} title="Hali promokod yo'q">
              Birinchisini yarating va o&apos;quvchiga yuboring.
            </EmptyState>
          ) : (
            <ul>
              {promos.map((p) => {
                const problem = promoProblem(p);
                const link = p.courseId ? courseLink(p.courseId, p.code) : null;
                return (
                  <li key={p.id} className="flex flex-col gap-2.5 border-b border-line px-4 py-3.5 text-[13.5px] last:border-b-0">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
                      <span className="mono text-[14.5px] font-semibold text-ink select-all">{p.code}</span>
                      <span className="chip mono">{p.percentOff === 100 ? "bepul" : `−${p.percentOff}%`}</span>
                      <StatusChip tone={problem ? "neutral" : "ok"}>
                        {p.disabledAt ? "To'xtatilgan" : problem ? "Tugagan" : "Faol"}
                      </StatusChip>
                      <span className="ml-auto">
                        <PromoToggle id={p.id} disabled={!!p.disabledAt} />
                      </span>
                    </div>
                    <p className="text-[12.5px] text-ink3">
                      {p.courseTitle ?? "Barcha kurslar"} ·{" "}
                      <span className="mono">
                        {p.useCount}/{p.maxUses ?? "∞"}
                      </span>{" "}
                      ishlatildi
                      {p.expiresAt && ` · ${formatDateTime(p.expiresAt)} gacha`}
                      {p.note && ` · ${p.note}`}
                    </p>
                    {link && !problem && <CopyField value={link} label={`${p.code} havolasi`} />}
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
        <Panel title="Yangi promokod" className="rise d2 self-start" bodyClassName="p-4">
          <PromoForm
            courses={courses.filter((c) => c.status !== "archived").map((c) => ({ id: c.id, title: c.title }))}
          />
        </Panel>
      </div>
    </div>
  );
}
