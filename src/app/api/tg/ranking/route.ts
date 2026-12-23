import { practiceRanking } from "@/lib/practice/bank";
import { asStudent } from "../_shared";

export async function GET(request: Request) {
  return asStudent(request, practiceRanking);
}
