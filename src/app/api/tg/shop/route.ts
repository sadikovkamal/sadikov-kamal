import { listShop } from "@/lib/sales/shop";
import { asStudent } from "../_shared";

/** Courses on sale that the student doesn't have. */
export async function GET(request: Request) {
  return asStudent(request, async (id) => ({ courses: await listShop(id) }));
}
