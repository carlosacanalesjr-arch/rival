import { getVerifiedUser, getUserSupabase } from "@/app/lib/server/auth";
import { buildAnalytics } from "@/app/lib/server/challengeAnalytics";
import { challengeToday } from "@/app/lib/runningGoals";
import { loadChallengeDefinitions } from "@/app/lib/server/customChallengeStore";
import { shareCounts } from "@/app/lib/server/eventShareStore";

export const dynamic = "force-dynamic";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

// /admin/analytics data: GET ?from=YYYY-MM-DD&to=YYYY-MM-DD&granularity=week|month. Admin
// (trainer) accounts only. Defaults to the last 90 days.
export async function GET(request) {
  await loadChallengeDefinitions();
  const caller = await getVerifiedUser(request);
  if (!caller?.isAdmin) return Response.json({ error: "Forbidden" }, { status: 403 });
  const params = new URL(request.url).searchParams;
  const to = DAY.test(params.get("to") || "") ? params.get("to") : challengeToday();
  const defaultFrom = new Date(Date.parse(`${to}T00:00:00Z`) - 90 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const from = DAY.test(params.get("from") || "") ? params.get("from") : defaultFrom;
  if (from > to) return Response.json({ error: "The start date must be before the end date." }, { status: 400 });
  const granularity = params.get("granularity") === "month" ? "month" : "week";
  const [analytics, eventShares] = await Promise.all([
    buildAnalytics({ supabase: getUserSupabase(request), from, to, granularity }),
    // Explore event shares by method (app/lib/server/eventShareStore.js); not ready until its
    // migration runs.
    shareCounts({ from, to }).catch((err) => {
      console.error("Couldn't count event shares", err);
      return { ready: false, total: 0, byMethod: {}, events: [] };
    }),
  ]);
  return Response.json({ ...analytics, eventShares });
}
