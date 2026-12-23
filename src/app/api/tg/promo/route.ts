import { db } from "@/db";
import { findPromo } from "@/lib/sales/shop";
import { asStudent, bodyOf } from "../_shared";

/** `{ code }` typed on the home screen → which course it is for (null = any). */
export async function POST(request: Request) {
  return asStudent(request, async () => {
    const { code } = await bodyOf(request);
    const p = await findPromo(db, typeof code === "string" ? code : "");
    return { code: p.code, courseId: p.courseId, percentOff: p.percentOff };
  }, "promo");
}
