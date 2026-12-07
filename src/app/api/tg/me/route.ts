import { NextResponse } from "next/server";
import { requireTelegramInitData } from "@/lib/telegram/request";
import { notify } from "@/lib/telegram/notify";
import {
  markBotStarted,
  redeemInvite,
  welcomeText,
  type RedeemResult,
} from "@/lib/students/mutations";
import { findTelegramRoles, listRequestsFor } from "@/lib/students/queries";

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
    // Welcome new group members only: a member joining one more course
    // through a course link already knows the bot.
    if (invite.ok && invite.newMember) {
      await notify(user.id, welcomeText(invite.teacherName));
    }
  }
  if (user.allows_write_to_pm) await markBotStarted(user.id);

  const [roles, requests] = await Promise.all([
    findTelegramRoles(user.id),
    listRequestsFor(user.id),
  ]);
  return NextResponse.json(
    {
      firstName: user.first_name,
      teacher: roles.teacher !== null,
      student: roles.student !== null,
      // Teachers who asked to add this account by ID (accept / decline).
      requests,
      invite: invite && (invite.ok ? "ok" : invite.reason),
      // True only on the call that actually joined (not on reloads).
      inviteJoined: invite?.ok ? invite.joined : false,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
