// Server-only. Part of the daily challenge reminder (Settings > Notifications): a member who
// checked off a program workout today (Central), is in a challenge that program links to
// (app/lib/programChallengeLinks.js), and hasn't logged anything to it today gets one in-app
// reminder to log it. Sent lazily when they open the app, like the other reminders, and not until
// an hour after the workout, so the in-app "Log this run?" prompt gets the first chance.
//
// Workouts come from program_challenge_prompts
// (supabase/migrations/20261219000000_program_challenge_prompts.sql), read as the member. Until
// that's run there's nothing to read and this sends nothing.
import { getRedis, programLogReminderSentKey } from "@/app/lib/kv";
import { getUserSupabase } from "@/app/lib/server/auth";
import { getChallenge, notify } from "@/app/lib/server/challengeStore";
import { isChallengeOpen } from "@/app/lib/challengeDates";
import { challengeToday, runDay } from "@/app/lib/runningGoals";
import { getProgram } from "@/app/lib/programsData";
import { linkForProgram } from "@/app/lib/programChallengeLinks";

const WAIT_AFTER_WORKOUT_MS = 60 * 60 * 1000;
const isMissing = (error) => ["PGRST205", "42P01", "42703", "PGRST204"].includes(error?.code);

// `records`: the member's own participant records. `isAdmin`: trainer/admin accounts also get it
// for challenge categories that haven't launched.
export async function sendProgramLogReminder(request, userId, records, { isAdmin = false, now = Date.now() } = {}) {
  const day = challengeToday(now);
  let rows;
  try {
    const { data, error } = await getUserSupabase(request)
      .from("program_challenge_prompts")
      .select("program_id, last_workout_on, last_workout_at")
      .eq("user_id", userId)
      .eq("last_workout_on", day);
    if (error) {
      if (!isMissing(error)) console.error("Couldn't read program workouts for reminders", error);
      return;
    }
    rows = data || [];
  } catch (err) {
    console.error("Couldn't read program workouts for reminders", err);
    return;
  }

  for (const row of rows) {
    if (now - Date.parse(row.last_workout_at) < WAIT_AFTER_WORKOUT_MS) continue;
    const program = getProgram(row.program_id);
    const link = linkForProgram(program, isAdmin);
    if (!link) continue;

    const joined = records
      .filter((p) => !p.disqualified)
      .map((p) => ({ p, challenge: getChallenge(p.challengeId) }))
      .filter(
        ({ challenge }) =>
          challenge &&
          challenge.category === link.challengeCategory &&
          link.loggableKinds.includes(challenge.kind) &&
          isChallengeOpen(challenge, now)
      );
    if (joined.length === 0) continue;

    const loggedToday = joined.some(
      ({ p }) => (p.runs || []).some((r) => runDay(r) === day) || (p.logs || []).some((l) => l.date === day)
    );
    if (loggedToday) return; // they've logged today: nothing to remind about

    // Claim it first so two app loads at once can't both send it. One a day at most.
    const first = await getRedis().set(programLogReminderSentKey(userId, day), 1, { nx: true, ex: 60 * 60 * 48 });
    if (!first) return;
    await notify(userId, {
      title: link.notificationTitle,
      body: link.notificationBody(program.title),
      action: { type: "open_challenge", challengeId: joined[0].challenge.id, log: true },
    });
    return;
  }
}
