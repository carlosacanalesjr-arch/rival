import { getRedis, INVALID_RESULTS_KEY } from "@/app/lib/kv";
import { getVerifiedUser, unauthorized } from "@/app/lib/server/auth";
import {
  getAllParticipants,
  publicParticipation,
  getBalances,
  getUnreadCount,
  notify,
  finalizeEndedChallenges,
  sendDueJoinReminders,
  sendDueDailyReminders,
} from "@/app/lib/server/challengeStore";
import { getNotificationPrefs } from "@/app/lib/server/notificationPrefs";
import { sendDueProgramLogReminders } from "@/app/lib/server/programChallengeStore";
import { deliverDisputeNotices, openJudgingCount, processDisputes } from "@/app/lib/server/disputeStore";
import { getRetentionDays } from "@/app/lib/server/videoRetentionStore";
import { DEFAULT_VIDEO_RETENTION_DAYS } from "@/app/lib/videoRetention";
import { refundExpiredCodes } from "@/app/lib/server/shopStore";
import { deliverPointsNotices } from "@/app/lib/server/pointsCelebrations";
import { loadChallengeDefinitions } from "@/app/lib/server/customChallengeStore";

export const dynamic = "force-dynamic";

// One call the app makes on load: real participant counts per challenge, seeded results an
// admin removed, and the signed-in caller's own participations, points, and unread
// notification count. Also the lazy trigger for awarding placement bonuses on ended challenges and
// for sending the caller any reminder that's due (Running join reminders, daily challenge
// reminders, including "log the program workout you checked off today"), skipping any the caller
// turned off in Settings.
export async function GET(request) {
  // Members only: a signed-out visitor gets nothing (proxy.js already turns most away).
  const caller = await getVerifiedUser(request);
  if (!caller) return unauthorized();
  await loadChallengeDefinitions();
  // Disputes first (replace late judges, make votes final), so a challenge whose last dispute just
  // closed can be finalized in the same call.
  await processDisputes();
  await finalizeEndedChallenges();

  const [participants, removed] = await Promise.all([
    getAllParticipants(),
    getRedis().hkeys(INVALID_RESULTS_KEY),
  ]);

  const counts = {};
  for (const p of participants) {
    if (!p.disqualified) counts[p.challengeId] = (counts[p.challengeId] || 0) + 1;
  }

  let me = null;
  if (caller) {
    const participations = {};
    const records = participants.filter((p) => p.userId === caller.userId);
    for (const p of records) participations[p.challengeId] = publicParticipation(p);
    // Before counting unread, so a reminder sent now shows on the bell right away. No settings
    // (couldn't read them) means no reminders this time.
    const prefs = await getNotificationPrefs(request, caller.userId);
    if (prefs?.challengeJoinReminder) await sendDueJoinReminders(caller.userId, new Set(Object.keys(participations)));
    if (prefs?.dailyChallengeReminder) {
      // Program workouts checked off today but not logged first; the general reminder skips the
      // challenges that one already covers.
      const covered = await sendDueProgramLogReminders(caller.userId, records, { isAdmin: caller.isAdmin });
      await sendDueDailyReminders(caller.userId, records.filter((p) => !covered.has(p.challengeId)));
    }
    // Dispute notices queued for the caller, if their "Disputes and judging" setting is on.
    await deliverDisputeNotices(caller.userId, prefs).catch((err) => console.error("Couldn't deliver dispute notices", err));
    // Points awards queued for the caller's bell, if their "Points updates" setting is on.
    await deliverPointsNotices(caller.userId, prefs, notify).catch((err) => console.error("Couldn't deliver points notices", err));
    // Expired, unused Shop codes give their points back before the balance is read.
    await refundExpiredCodes(caller.userId);
    const [{ lifetime, spendable }, unread, judging] = await Promise.all([
      getBalances(caller.userId),
      getUnreadCount(caller.userId),
      openJudgingCount(caller.userId).catch(() => 0),
    ]);
    // `points` is the lifetime total (leaderboards, badges); `spendable` is what the Shop can spend.
    // `judging`: disputes the caller was picked to judge and hasn't voted on yet.
    me = { participations, points: lifetime, spendable, unread, judging };
  }

  // The admin's video retention setting (days after results are final), for the challenge rules.
  const videoRetentionDays = await getRetentionDays().catch(() => DEFAULT_VIDEO_RETENTION_DAYS);
  return Response.json({ counts, removed: removed || [], me, videoRetentionDays });
}
