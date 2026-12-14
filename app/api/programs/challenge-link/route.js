import { getVerifiedUser } from "@/app/lib/server/auth";
import {
  dismissSuggestion,
  getSuggestionDismissals,
  linkedProgram,
  recordProgramWorkout,
} from "@/app/lib/server/programChallengeStore";
import { challengeToday } from "@/app/lib/runningGoals";

export const dynamic = "force-dynamic";

// Programs ↔ challenges (app/lib/programChallenges.js).
//   GET                                       -> { dismissals: { programId: { count, day } }, today }
//   POST { action: "dismiss", programId }     -> "Not now" on a program's challenge suggestion
//   POST { action: "workout", programId, done } -> a program day checked off (or unchecked) today,
//                                                for the daily "log it" reminder
export async function GET(request) {
  const caller = await getVerifiedUser(request);
  if (!caller) return Response.json({ error: "Sign in first" }, { status: 401 });
  return Response.json({ dismissals: await getSuggestionDismissals(caller.userId), today: challengeToday() });
}

export async function POST(request) {
  const caller = await getVerifiedUser(request);
  if (!caller) return Response.json({ error: "Sign in first" }, { status: 401 });
  const body = (await request.json().catch(() => null)) || {};
  const program = linkedProgram(body.programId);
  if (!program) return Response.json({ error: "Program not found" }, { status: 404 });

  if (body.action === "dismiss") {
    return Response.json({ dismissal: await dismissSuggestion(caller.userId, program) });
  }
  if (body.action === "workout") {
    await recordProgramWorkout(caller.userId, program, body.done !== false);
    return Response.json({ ok: true });
  }
  return Response.json({ error: "Unknown action" }, { status: 400 });
}
