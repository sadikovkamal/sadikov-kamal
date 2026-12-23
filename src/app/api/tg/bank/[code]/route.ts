import { actOnProblem, answerQuestion, getPublicProblem, getPublicQuestion } from "@/lib/practice/bank";
import { itemLink } from "@/lib/sales/links";
import { asStudent, bodyOf } from "../../_shared";

type Params = { params: Promise<{ code: string }> };

/** One public item: `P…` a problem, `T…` a test question. */
export async function GET(request: Request, { params }: Params) {
  const { code } = await params;
  return asStudent(request, async (id) => ({
    ...(code.startsWith("T") ? await getPublicQuestion(id, code) : await getPublicProblem(id, code)),
    link: itemLink(code),
  }));
}

/** Problem: `{ action: "check" | "solved" | "reveal", answer? }`; question: `{ optionId }` or `{ text }`. */
export async function POST(request: Request, { params }: Params) {
  const { code } = await params;
  return asStudent(
    request,
    async (id) => {
      const body = await bodyOf(request);
      return code.startsWith("T") ? answerQuestion(id, code, body) : actOnProblem(id, code, body);
    },
    "answer"
  );
}
