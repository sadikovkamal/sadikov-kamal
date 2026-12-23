import { listExams } from "@/lib/exams/student";
import { bankCounts, practiceStats, problemOfDay } from "@/lib/practice/bank";
import { asStudent } from "../_shared";

/** The home screen: exams on now or next, today's problem, my numbers. */
export async function GET(request: Request) {
  return asStudent(request, async (id) => {
    const [exams, today, stats, counts] = await Promise.all([
      listExams(id),
      problemOfDay(id),
      practiceStats(id),
      bankCounts(),
    ]);
    const live = exams.filter((e) => e.phase !== "ended");
    return {
      // A running attempt first, then olympiads, then what is always open.
      exams: live
        .filter((e) => e.running || e.kind === "olympiad")
        .sort((a, b) => Number(b.running) - Number(a.running))
        .slice(0, 3),
      examCount: live.length,
      today,
      stats,
      counts,
    };
  });
}
