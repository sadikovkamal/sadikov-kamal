"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export interface ActivitySeries {
  day: string; // YYYY-MM-DD
  count: number;
}

const MONTHS = ["yan", "fev", "mar", "apr", "may", "iyn", "iyl", "avg", "sen", "okt", "noy", "dek"];

/** "2026-12-04" → "4-dek" (Uzbek short date, as on the Grafit boards). */
function shortDay(iso: string): string {
  const [, m, d] = iso.split("-");
  const mi = Number(m) - 1;
  return `${Number(d)}-${MONTHS[mi] ?? m}`;
}

const TICK = { fontSize: 11, fill: "var(--g-ink3)", fontFamily: "var(--font-mono)" };

/**
 * Daily additions over a fixed window (typically 30 days). Grafit bar
 * chart: quiet s3 columns, the hovered day lights up indigo with a
 * .pane tooltip. Thin 1px grid, mono ticks.
 */
export function ActivityChart({ series }: { series: ActivitySeries[] }) {
  if (series.length === 0 || series.every((d) => d.count === 0)) {
    return (
      <div className="flex h-[180px] flex-col items-center justify-center gap-2 text-center">
        <p className="math text-[28px] leading-none text-ink3" aria-hidden>
          ∅
        </p>
        <p className="muted text-[13px]">Bu davrda masala qo&apos;shilmagan</p>
      </div>
    );
  }
  const tickEvery = Math.ceil(series.length / 5);
  return (
    <div
      className="h-[180px] w-full"
      role="img"
      aria-label={`So'nggi ${series.length} kunda qo'shilgan masalalar grafigi`}
    >
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={series} margin={{ left: -8, right: 0, top: 8, bottom: 0 }} barCategoryGap="18%">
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
          <YAxis
            allowDecimals={false}
            tick={TICK}
            axisLine={false}
            tickLine={false}
            width={32}
          />
          <Tooltip
            cursor={false}
            content={({ active, payload, label }) =>
              active && payload?.length ? (
                <div className="pane mono px-2 py-1.5 text-[11px] text-ink">
                  {shortDay(String(label ?? ""))} · {Number(payload[0]?.value ?? 0)} ta
                </div>
              ) : null
            }
          />
          <Bar
            dataKey="count"
            fill="var(--g-s3)"
            radius={[3, 3, 0, 0]}
            activeBar={{ fill: "var(--g-acc)" }}
            isAnimationActive={false}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
