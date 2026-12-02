import { NextResponse } from "next/server";
import { requireTelegramInitData } from "@/lib/telegram/request";
import { notify } from "@/lib/telegram/notify";
import {
  markBotStarted,
  redeemInvite,
  welcomeText,
  type RedeemResult,
} from "@/lib/students/mutations";
import { findTelegramRoles } from "@/lib/students/queries";

/**
 * Mini App entry call: which roles does this Telegram account have?
 * Opened from an invite link (`?startapp=<token>`, signed in initData as
 * start_param) it first joins the teacher's group — idempotent, so every
 * reload with the same initData is safe.
 */
export async function GET(request: Request) {
  const auth = await requireTelegramInitData(request);
  if (!auth.ok) return auth.response;
  const { user, startParam } = auth.data;

  let invite: RedeemResult | undefined;
  if (startParam) {
    invite = await redeemInvite(startParam, user);
    if (invite.ok && invite.joined) {
      await notify(user.id, welcomeText(invite.teacherName));
    }
  }
  if (user.allows_write_to_pm) await markBotStarted(user.id);

  const roles = await findTelegramRoles(user.id);
  return NextResponse.json(
    {
      firstName: user.first_name,
      teacher: roles.teacher !== null,
      student: roles.student !== null,
      invite: invite && (invite.ok ? "ok" : invite.reason),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
