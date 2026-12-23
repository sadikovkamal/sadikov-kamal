import { bankTopics, examHistory, practiceStats } from "@/lib/practice/bank";
import { asStudent } from "../_shared";

/** My numbers, progress by topic and exam results. */
export async function GET(request: Request) {
  return asStudent(request, async (id) => {
    const [stats, topics, exams] = await Promise.all([
      practiceStats(id),
      bankTopics(id, "problem"),
      examHistory(id),
    ]);
    return { stats, topics, exams };
  });
}
