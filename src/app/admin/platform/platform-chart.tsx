"use client";

import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

const MONTHS = ["yan", "fev", "mar", "apr", "may", "iyn", "iyl", "avg", "sen", "okt", "noy", "dek"];

/** "2026-12-04" → "4-dek". */
function shortDay(iso: string): string {
  const [, m, d] = iso.split("-");
  return `${Number(d)}-${MONTHS[Number(m) - 1] ?? m}`;
}

const TICK = { fontSize: 11, fill: "var(--g-ink3)", fontFamily: "var(--font-mono)" };

/**
 * 30-day platform activity: solutions sent (solid indigo line, flat soft
 * fill) and students joined (dashed green line). Legend lives in the
 * card header (see page.tsx), tooltip is a .pane.
 */
export function PlatformActivityChart({
  series,
}: {
  series: { day: string; submissions: number; students: number }[];
}) {
  if (series.every((d) => d.submissions === 0 && d.students === 0)) {
    return (
      <div className="flex h-[200px] flex-col items-center justify-center gap-2 text-center">
        <p className="math text-[28px] leading-none text-ink3" aria-hidden>
          ∅
        </p>
        <p className="muted text-[13px]">So&apos;nggi 30 kunda faollik bo&apos;lmagan</p>
      </div>
    );
  }
  const tickEvery = Math.ceil(series.length / 5);
  return (
    <div
      className="h-[200px] w-full"
      role="img"
      aria-label="So'nggi 30 kunda yuborilgan topshiriqlar va yangi o'quvchilar grafigi"
    >
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={series} margin={{ left: -8, right: 4, top: 8, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--g-line)" strokeWidth={1} />
          <XAxis
            dataKey="day"
            tick={TICK}
            axisLine={{ stroke: "var(--g-line2)" }}
            tickLine={false}
            interval={tickEvery - 1}
            tickFormatter={shortDay}
            tickMargin={8}
          />
          <YAxis allowDecimals={false} tick={TICK} axisLine={false} tickLine={false} width={32} />
          <Tooltip
            cursor={{ stroke: "var(--g-line2)", strokeWidth: 1 }}
            content={({ active, payload, label }) => {
              if (!active || !payload?.length) return null;
              const row = payload[0]?.payload as { submissions: number; students: number } | undefined;
              return (
                <div className="pane flex flex-col gap-1 px-2.5 py-2 text-[12px]">
                  <span className="mono text-[11px] text-ink3">{shortDay(String(label ?? ""))}</span>
                  <span className="flex items-center gap-2 text-ink">
                    <span className="h-0.5 w-2.5 bg-acc-ink" aria-hidden />
                    Topshiriqlar
                    <span className="mono ml-auto pl-3">{row?.submissions ?? 0}</span>
                  </span>
                  <span className="flex items-center gap-2 text-ink">
                    <span className="h-0.5 w-2.5 bg-ok" aria-hidden />
                    Yangi o&apos;quvchilar
                    <span className="mono ml-auto pl-3">{row?.students ?? 0}</span>
                  </span>
                </div>
              );
            }}
          />
          <Area
            type="monotone"
            dataKey="submissions"
            name="Topshiriqlar"
            stroke="var(--g-acc-ink)"
            strokeWidth={2}
            fill="var(--g-acc-soft)"
            fillOpacity={1}
            activeDot={{ r: 4, fill: "var(--g-bg)", stroke: "var(--g-acc-ink)", strokeWidth: 2 }}
            isAnimationActive={false}
          />
          <Area
            type="monotone"
            dataKey="students"
            name="Yangi o'quvchilar"
            stroke="var(--g-ok)"
            strokeWidth={1.6}
            strokeDasharray="4 4"
            fill="transparent"
            activeDot={{ r: 3.5, fill: "var(--g-bg)", stroke: "var(--g-ok)", strokeWidth: 2 }}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
