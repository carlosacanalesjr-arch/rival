import { getVerifiedUser, unauthorized } from "@/app/lib/server/auth";
import { getRedis, liftCoachUsageKey } from "@/app/lib/kv";
import { monthKey } from "@/app/lib/shop/shopConfig";
import {
  AI_ANALYSES_PER_MONTH,
  AI_TRAINER_UNLIMITED,
  canUseAiCoaching,
} from "@/app/lib/liftAnalyzer/liftConfig";
import { CoachError, cleanNumbers, coachConfigured, writeCoachingTips } from "@/app/lib/server/liftCoach";

export const dynamic = "force-dynamic";

// AI coaching tips for a lift (lift analyzer, phase 2). The member sends the analysis numbers
// (never the video); the reply is 2-4 short tips. Limited to AI_ANALYSES_PER_MONTH per member
// per month (app/lib/liftAnalyzer/liftConfig.js); trainer/admin accounts aren't limited.

const asUser = (caller) => ({ isTrainer: caller.isAdmin });
const unlimited = (caller) => AI_TRAINER_UNLIMITED && caller.isAdmin;
const KEY_TTL_SECONDS = 40 * 24 * 60 * 60;

async function usedThisMonth(userId) {
  const used = Number(await getRedis().get(liftCoachUsageKey(userId, monthKey())));
  return Number.isFinite(used) ? used : 0;
}

function status(caller, used) {
  return {
    enabled: true,
    configured: coachConfigured(),
    unlimited: unlimited(caller),
    limit: AI_ANALYSES_PER_MONTH,
    remaining: unlimited(caller) ? null : Math.max(0, AI_ANALYSES_PER_MONTH - used),
  };
}

// { enabled, configured, unlimited, limit, remaining }
export async function GET(request) {
  const caller = await getVerifiedUser(request);
  if (!caller) return unauthorized();
  if (!canUseAiCoaching(asUser(caller))) return Response.json({ enabled: false });
  try {
    return Response.json(status(caller, await usedThisMonth(caller.userId)));
  } catch (err) {
    console.error("Lift coach: couldn't read usage", err);
    return Response.json({ ...status(caller, 0), remaining: unlimited(caller) ? null : AI_ANALYSES_PER_MONTH });
  }
}

// Body: { numbers } (the analysis summary). Returns { tips, remaining } or { error }.
export async function POST(request) {
  const caller = await getVerifiedUser(request);
  if (!caller) return unauthorized();
  if (!canUseAiCoaching(asUser(caller))) return Response.json({ error: "Coaching tips are coming soon." }, { status: 403 });
  if (!coachConfigured()) return Response.json({ error: "Coaching tips aren't set up yet." }, { status: 503 });

  const body = await request.json().catch(() => null);
  const numbers = cleanNumbers(body?.numbers);
  if (!numbers) return Response.json({ error: "Analyze a lift first." }, { status: 400 });

  // Take one of this month's analyses up front (so two taps at once can't both slip through),
  // and give it back if the tips don't come.
  const redis = getRedis();
  const key = liftCoachUsageKey(caller.userId, monthKey());
  let counted = false;
  if (!unlimited(caller)) {
    const used = await redis.incr(key);
    if (used === 1) await redis.expire(key, KEY_TTL_SECONDS);
    if (used > AI_ANALYSES_PER_MONTH) {
      await redis.decr(key);
      return Response.json(
        { error: `You've used this month's ${AI_ANALYSES_PER_MONTH} coaching analyses. More next month.`, remaining: 0 },
        { status: 429 }
      );
    }
    counted = true;
  }

  try {
    const tips = await writeCoachingTips(numbers);
    const remaining = unlimited(caller) ? null : Math.max(0, AI_ANALYSES_PER_MONTH - (await usedThisMonth(caller.userId)));
    return Response.json({ tips, remaining });
  } catch (err) {
    if (counted) await redis.decr(key).catch(() => {});
    if (err instanceof CoachError) return Response.json({ error: err.message }, { status: err.status });
    console.error("Lift coach failed", err);
    return Response.json({ error: "Couldn't get coaching tips right now. Try again." }, { status: 500 });
  }
}
