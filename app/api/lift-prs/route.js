import { getVerifiedUser } from "@/app/lib/server/auth";
import { loadChallengeDefinitions } from "@/app/lib/server/customChallengeStore";
import { liftStatus } from "@/app/lib/server/liftStore";
import { canOpenChallengeCategory } from "@/app/lib/challengeCategories";
import { LIFT_CATEGORY } from "@/app/lib/liftLog";

export const dynamic = "force-dynamic";

// Olympic Weightlifting PR tracking (app/lib/liftLog.js): the caller's badges, PR count, and this
// month's PR points ("earned" | "pending" | "none").
export async function GET(request) {
  await loadChallengeDefinitions();
  const caller = await getVerifiedUser(request);
  if (!caller) return Response.json({ error: "Sign in first" }, { status: 401 });
  if (!canOpenChallengeCategory(LIFT_CATEGORY, caller.isAdmin)) return Response.json({ error: `${LIFT_CATEGORY} is coming soon.` }, { status: 403 });
  return Response.json(await liftStatus(caller.userId));
}
