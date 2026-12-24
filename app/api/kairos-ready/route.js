import { getVerifiedUser, getUserSupabase } from "@/app/lib/server/auth";
import { loadChallengeDefinitions } from "@/app/lib/server/customChallengeStore";
import { readProfileDivision } from "@/app/lib/server/divisionStore";
import { lockedResponse } from "@/app/lib/server/locks";
import { addReadyAttempt, changeReady, PersonalTestError, readyStatus } from "@/app/lib/server/personalTestStore";
import { readyConfig } from "@/app/lib/readyTest";
import { ageFrom } from "@/app/lib/safetyPrep";
import { addDays, centralToday } from "@/app/lib/hundredDays";

export const dynamic = "force-dynamic";

// The Kairos Ready Test (app/lib/readyTest.js): for every member.
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const BACKFILL_DAYS = 730;

async function load(request) {
  await loadChallengeDefinitions();
  const caller = await getVerifiedUser(request);
  if (!caller) return { response: Response.json({ error: "Sign in first" }, { status: 401 }) };
  const profile = await readProfileDivision(getUserSupabase(request), caller.userId);
  const age = ageFrom(profile.birthYear, Number(centralToday().slice(0, 4)));
  return { caller, profileGroup: profile.sex || age != null ? { sex: profile.sex, age } : null };
}

export async function GET(request) {
  const { response, caller, profileGroup } = await load(request);
  if (response) return response;
  let me = await readyStatus(caller.userId, profileGroup);
  let newBadges = [];
  if (me.pending) {
    // Scores change when the admin edits the tables: record any level reached since last time.
    const out = await changeReady(caller.userId, profileGroup, () => ({})).catch(() => null);
    if (out) {
      newBadges = out.newBadges;
      me = await readyStatus(caller.userId, profileGroup);
    }
  }
  return Response.json({ config: readyConfig(), me, newBadges, today: centralToday() });
}

// { action: "attempt", date, results } | { action: "delete", id } | { action: "group", sex, age } | { action: "group", clear: true }
export async function POST(request) {
  const { response, caller, profileGroup } = await load(request);
  if (response) return response;
  const body = (await request.json().catch(() => null)) || {};
  return lockedResponse(async () => {
    try {
      const out = await changeReady(caller.userId, profileGroup, (record) => {
        if (body.action === "attempt") {
          const today = centralToday();
          if (!DAY.test(body.date || "") || body.date > today || body.date < addDays(today, -BACKFILL_DAYS)) {
            throw new PersonalTestError("Pick the day you did it (up to two years back).");
          }
          return { attempt: addReadyAttempt(record, body) };
        }
        if (body.action === "delete") {
          const before = record.attempts.length;
          record.attempts = record.attempts.filter((a) => a.id !== body.id);
          if (record.attempts.length === before) throw new PersonalTestError("That test is already gone.", 404);
          return {};
        }
        if (body.action === "group") {
          if (body.clear) {
            record.group = null;
            return {};
          }
          const sex = body.sex === "male" || body.sex === "female" ? body.sex : null;
          const age = Number(body.age);
          if (!sex || !Number.isInteger(age) || age < 13 || age > 90) throw new PersonalTestError("Pick your gender and enter your age.");
          record.group = { sex, age };
          return {};
        }
        throw new PersonalTestError("Unknown action.");
      });
      return Response.json({ ok: true, ...out, me: await readyStatus(caller.userId, profileGroup) });
    } catch (err) {
      if (err instanceof PersonalTestError) return Response.json({ error: err.message }, { status: err.status });
      throw err;
    }
  });
}
