import { NextResponse } from "next/server";
import { requireTelegramUser } from "@/lib/telegram/request";
import { notify } from "@/lib/telegram/notify";
import {
  markBotStarted,
  redeemInvite,
  welcomeText,
  type RedeemResult,
} from "@/lib/students/mutations";
import { listRequestsFor } from "@/lib/students/queries";
import { listMentees } from "@/lib/courses/mentor";
import { parseStartParam } from "@/lib/sales/links";

/**
 * Mini App entry call: who is this, and where did the link they opened
 * lead? An invite is redeemed here (idempotent, so every reload with the
 * same initData is safe); a course or mentor link becomes `startPath`,
 * which the client opens once.
 */
export async function GET(request: Request) {
  const auth = await requireTelegramUser(request);
  if (!auth.ok) return auth.response;
  const { user, startParam } = auth.data;
  const start = parseStartParam(startParam);

  let invite: RedeemResult | undefined;
  if (startParam && (!start || start.kind === "invite")) {
    invite = await redeemInvite(startParam, user);
    // Welcome new group members only: a member joining one more course
    // through a course link already knows the bot.
    if (invite.ok && invite.newMember) {
      await notify(user.id, welcomeText(invite.teacherName));
    }
  }
  if (user.allows_write_to_pm) await markBotStarted(user.id);

  const [mentees, requests] = await Promise.all([
    listMentees(auth.studentId),
    listRequestsFor(user.id),
  ]);
  return NextResponse.json(
    {
      firstName: user.first_name,
      /** Set when this account is someone's mentor. */
      mentor: mentees.length
        ? { students: new Set(mentees.map((m) => m.studentId)).size, waiting: mentees.reduce((n, m) => n + m.waiting, 0) }
        : null,
      // The admin asked to add this account by ID (accept / decline).
      requests,
      invite: invite && (invite.ok ? "ok" : invite.reason),
      // True only on the call that actually joined (not on reloads).
      inviteJoined: invite?.ok ? invite.joined : false,
      startPath:
        start?.kind === "course"
          ? `/tg/shop/${start.courseId}${start.promo ? `?promo=${start.promo}` : ""}`
          : start?.kind === "mentor"
            ? `/tg/m/accept/${start.token}`
            : start?.kind === "exam"
              ? `/tg/o/${start.examId}`
              : start?.kind === "item"
                ? `/tg/${start.code.startsWith("T") ? "t" : "p"}/${start.code}`
                : null,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
