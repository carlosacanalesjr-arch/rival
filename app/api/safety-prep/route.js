import { getVerifiedUser, getUserSupabase } from "@/app/lib/server/auth";
import { loadChallengeDefinitions } from "@/app/lib/server/customChallengeStore";
import { readProfileDivision } from "@/app/lib/server/divisionStore";
import { lockedResponse } from "@/app/lib/server/locks";
import { changeSafety, isListedAgency, newAttempt, SafetyError, safetyStatus } from "@/app/lib/server/safetyPrepStore";
import { canOpenChallengeCategory } from "@/app/lib/challengeCategories";
import { ageFrom, SAFETY_CATEGORY, safetyConfig, visibleAgencies } from "@/app/lib/safetyPrep";
import { addDays, centralToday } from "@/app/lib/hundredDays";

export const dynamic = "force-dynamic";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const BACKFILL_DAYS = 730;

async function load(request) {
  await loadChallengeDefinitions();
  const caller = await getVerifiedUser(request);
  if (!caller) return { response: Response.json({ error: "Sign in first" }, { status: 401 }) };
  if (!canOpenChallengeCategory(SAFETY_CATEGORY, caller.isAdmin)) return { response: Response.json({ error: `${SAFETY_CATEGORY} is coming soon.` }, { status: 403 }) };
  const profile = await readProfileDivision(getUserSupabase(request), caller.userId);
  const age = ageFrom(profile.birthYear, Number(centralToday().slice(0, 4)));
  return { caller, profileGroup: profile.sex || age != null ? { sex: profile.sex, age } : null };
}

// The admin's setup as members see it (hidden agencies left out) and the caller's own record.
function publicConfig(isAdmin) {
  const cfg = safetyConfig();
  return { ...cfg, agencies: isAdmin ? cfg.agencies : visibleAgencies(cfg) };
}

export async function GET(request) {
  const { response, caller, profileGroup } = await load(request);
  if (response) return response;
  let me = await safetyStatus(caller.userId, profileGroup);
  let newBadges = [];
  if (me.pending) {
    // Record (and announce) them now; if the lock is busy they're picked up next time.
    const out = await changeSafety(caller.userId, profileGroup, () => ({})).catch(() => null);
    if (out) {
      newBadges = out.newBadges;
      me = await safetyStatus(caller.userId, profileGroup);
    }
  }
  return Response.json({ config: publicConfig(caller.isAdmin), me, newBadges });
}

// { action: "follow", agency, on } | { action: "group", sex, age } | { action: "attempt", agency,
// assessment, date, results } | { action: "delete", id }
export async function POST(request) {
  const { response, caller, profileGroup } = await load(request);
  if (response) return response;
  const body = (await request.json().catch(() => null)) || {};
  return lockedResponse(async () => {
    try {
      const out = await changeSafety(caller.userId, profileGroup, (record) => {
        if (body.action === "follow") {
          if (!isListedAgency(body.agency)) throw new SafetyError("That agency isn't listed.", 404);
          const set = new Set(record.following);
          if (body.on === false) set.delete(body.agency);
          else set.add(body.agency);
          record.following = [...set].filter(isListedAgency);
          return {};
        }
        if (body.action === "group") {
          if (body.clear) {
            record.group = null;
            return {};
          }
          const sex = body.sex === "male" || body.sex === "female" ? body.sex : null;
          const age = Number(body.age);
          if (!sex || !Number.isInteger(age) || age < 16 || age > 80) throw new SafetyError("Pick your gender and enter your age (16–80).");
          record.group = { sex, age };
          return {};
        }
        if (body.action === "attempt") {
          const today = centralToday();
          if (!DAY.test(body.date || "") || body.date > today || body.date < addDays(today, -BACKFILL_DAYS)) {
            throw new SafetyError("Pick the day you did it (up to two years back).");
          }
          const attempt = newAttempt(record, { agencyKey: body.agency, assessmentKey: body.assessment, date: body.date, results: body.results });
          if (!record.following.includes(attempt.agency)) record.following.push(attempt.agency);
          return { attempt };
        }
        if (body.action === "delete") {
          const before = record.attempts.length;
          record.attempts = record.attempts.filter((a) => a.id !== body.id);
          if (record.attempts.length === before) throw new SafetyError("That attempt is already gone.", 404);
          return {};
        }
        throw new SafetyError("Unknown action.");
      });
      return Response.json({ ok: true, ...out, me: await safetyStatus(caller.userId, profileGroup) });
    } catch (err) {
      if (err instanceof SafetyError) return Response.json({ error: err.message }, { status: err.status });
      throw err;
    }
  });
}
