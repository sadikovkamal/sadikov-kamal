import { unstable_rethrow } from "next/navigation";
import { isReadOnlyError, READ_ONLY_MESSAGE } from "@/lib/auth/read-only";

/**
 * Message for an error *thrown* by a server action (as opposed to an
 * `{ error }` result). Call it first thing in the `catch`:
 *
 * - A `redirect()` inside the action reaches the client as a rejected
 *   promise that Next's boundaries must receive — it is rethrown here,
 *   so catching around a redirecting action stays safe.
 * - Production strips thrown messages, so anything but the view-mode
 *   refusal gets a generic text.
 */
export function actionErrorMessage(
  e: unknown,
  fallback = "Xatolik yuz berdi. Qayta urinib ko'ring."
): string {
  unstable_rethrow(e);
  return isReadOnlyError(e) ? READ_ONLY_MESSAGE : fallback;
}
