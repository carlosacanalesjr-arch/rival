import { getRedis, INVALID_RESULTS_KEY } from "@/app/lib/kv";
import { getVerifiedUser } from "@/app/lib/server/auth";
import {
  getAllParticipants,
  publicParticipation,
  getBalances,
  getUnreadCount,
  finalizeEndedChallenges,
  sendDueJoinReminders,
  sendDueDailyReminders,
} from "@/app/lib/server/challengeStore";
import { getNotificationPrefs } from "@/app/lib/server/notificationPrefs";
import { sendDueProgramLogReminders } from "@/app/lib/server/programChallengeStore";

export const dynamic = "force-dynamic";

// One call the app makes on load: real participant counts per challenge, seeded results an
// admin removed, and — for a signed-in caller — their own participations, points, and unread
// notification count. Also the lazy trigger for awarding placement bonuses on ended challenges and
// for sending the caller any reminder that's due (Running join reminders, daily challenge
// reminders, including "log the program workout you checked off today"), skipping any the caller
// turned off in Settings.
export async function GET(request) {
  await finalizeEndedChallenges();

  const caller = await getVerifiedUser(request);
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
    const [{ lifetime, spendable }, unread] = await Promise.all([getBalances(caller.userId), getUnreadCount(caller.userId)]);
    // `points` is the lifetime total (leaderboards, badges); `spendable` is what the Shop can spend.
    me = { participations, points: lifetime, spendable, unread };
  }

  return Response.json({ counts, removed: removed || [], me });
}
