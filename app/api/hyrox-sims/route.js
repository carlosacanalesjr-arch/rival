import { getVerifiedUser, getUserSupabase } from "@/app/lib/server/auth";
import { loadChallengeDefinitions } from "@/app/lib/server/customChallengeStore";
import { readProfileDivision } from "@/app/lib/server/divisionStore";
import { lockedResponse } from "@/app/lib/server/locks";
import { addSimLog, changeSims, PersonalTestError, readSims } from "@/app/lib/server/personalTestStore";
import { canOpenChallengeCategory } from "@/app/lib/challengeCategories";
import { SIMS_CATEGORY, simsConfig } from "@/app/lib/hyroxSims";
import { addDays, centralToday } from "@/app/lib/hundredDays";

export const dynamic = "force-dynamic";

// HYROX simulations (app/lib/hyroxSims.js): personal, badge only. Behind the HYROX launch switch.
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const BACKFILL_DAYS = 730;

async function load(request) {
  await loadChallengeDefinitions();
  const caller = await getVerifiedUser(request);
  if (!caller) return { response: Response.json({ error: "Sign in first" }, { status: 401 }) };
  if (!canOpenChallengeCategory(SIMS_CATEGORY, caller.isAdmin)) return { response: Response.json({ error: `${SIMS_CATEGORY} is coming soon.` }, { status: 403 }) };
  return { caller };
}

function publicConfig(isAdmin) {
  const cfg = simsConfig();
  return isAdmin ? cfg : { sims: Object.fromEntries(Object.entries(cfg.sims).filter(([, s]) => !s.hidden)) };
}

export async function GET(request) {
  const { response, caller } = await load(request);
  if (response) return response;
  const [me, profile] = await Promise.all([readSims(caller.userId), readProfileDivision(getUserSupabase(request), caller.userId)]);
  return Response.json({ config: publicConfig(caller.isAdmin), me, sex: profile.sex, today: centralToday() });
}

// { action: "log", sim, date, division, total, splits } | { action: "delete", id }
export async function POST(request) {
  const { response, caller } = await load(request);
  if (response) return response;
  const body = (await request.json().catch(() => null)) || {};
  return lockedResponse(async () => {
    try {
      const out = await changeSims(caller.userId, (record) => {
        if (body.action === "log") {
          const today = centralToday();
          if (!DAY.test(body.date || "") || body.date > today || body.date < addDays(today, -BACKFILL_DAYS)) {
            throw new PersonalTestError("Pick the day you did it (up to two years back).");
          }
          return { log: addSimLog(record, body) };
        }
        if (body.action === "delete") {
          const before = record.logs.length;
          record.logs = record.logs.filter((l) => l.id !== body.id);
          if (record.logs.length === before) throw new PersonalTestError("That log is already gone.", 404);
          return {};
        }
        throw new PersonalTestError("Unknown action.");
      });
      return Response.json({ ok: true, ...out, me: await readSims(caller.userId) });
    } catch (err) {
      if (err instanceof PersonalTestError) return Response.json({ error: err.message }, { status: err.status });
      throw err;
    }
  });
}
