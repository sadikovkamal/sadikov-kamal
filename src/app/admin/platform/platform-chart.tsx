"use client";

import { Bar, BarChart, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

const SUBMISSIONS = "oklch(0.52 0.18 264)";
const STUDENTS = "oklch(0.7 0.15 160)";

/** 30-day platform activity: solutions sent and students joined per day. */
export function PlatformActivityChart({
  series,
}: {
  series: { day: string; submissions: number; students: number }[];
}) {
  if (series.every((d) => d.submissions === 0 && d.students === 0)) {
    return (
      <div className="flex h-[180px] items-center justify-center text-xs text-muted-foreground">
        So&apos;nggi 30 kunda faollik bo&apos;lmagan
      </div>
    );
  }
  const tickEvery = Math.ceil(series.length / 6);
  const tick = { fontSize: 10, fill: "oklch(0.556 0 0)" };
  return (
    <ResponsiveContainer width="100%" height={180}>
      <BarChart data={series} margin={{ left: 0, right: 4, top: 4, bottom: 0 }}>
        <XAxis
          dataKey="day"
          tick={tick}
          axisLine={false}
          tickLine={false}
          interval={tickEvery - 1}
          tickFormatter={(d: string) => {
            const [, m, day] = d.split("-");
            return `${Number(day)}/${Number(m)}`;
          }}
        />
        <YAxis allowDecimals={false} tick={tick} axisLine={false} tickLine={false} width={28} />
        <Tooltip
          cursor={{ fill: "oklch(0.95 0 0)" }}
          contentStyle={{ fontSize: "11px", borderRadius: "8px", border: "1px solid oklch(0.92 0 0)", padding: "4px 8px" }}
        />
        <Legend iconSize={8} wrapperStyle={{ fontSize: "11px" }} />
        <Bar dataKey="submissions" name="Topshiriqlar" fill={SUBMISSIONS} radius={[3, 3, 0, 0]} />
        <Bar dataKey="students" name="Yangi o'quvchilar" fill={STUDENTS} radius={[3, 3, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}
