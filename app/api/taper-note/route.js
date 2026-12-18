import { getUserSupabase, getVerifiedUser, unauthorized } from "@/app/lib/server/auth";
import { getRedis, taperNoteUsageKey } from "@/app/lib/kv";
import { monthKey } from "@/app/lib/shop/shopConfig";
import { TAPER_AI_NOTES_PER_MONTH, TAPER_AI_TRAINER_UNLIMITED, canUseTaperNote } from "@/app/lib/taper/taperConfig";
import { NoteError, noteConfigured, noteFacts, writeTaperNote } from "@/app/lib/server/taperCoach";

export const dynamic = "force-dynamic";

// The optional AI coach note about a member's taper (switch: TAPER_AI_NOTE in
// app/lib/taper/taperConfig.js). Uses ANTHROPIC_API_KEY and a monthly limit per member, the same
// way as the lift analyzer's coaching tips. Trainer/admin accounts aren't limited.

const asUser = (caller) => ({ isTrainer: caller.isAdmin });
const unlimited = (caller) => TAPER_AI_TRAINER_UNLIMITED && caller.isAdmin;
const KEY_TTL_SECONDS = 40 * 24 * 60 * 60;

async function usedThisMonth(userId) {
  const used = Number(await getRedis().get(taperNoteUsageKey(userId, monthKey())));
  return Number.isFinite(used) ? used : 0;
}

function status(caller, used) {
  return {
    enabled: true,
    configured: noteConfigured(),
    unlimited: unlimited(caller),
    limit: TAPER_AI_NOTES_PER_MONTH,
    remaining: unlimited(caller) ? null : Math.max(0, TAPER_AI_NOTES_PER_MONTH - used),
  };
}

// { enabled, configured, unlimited, limit, remaining }
export async function GET(request) {
  const caller = await getVerifiedUser(request);
  if (!caller) return unauthorized();
  if (!canUseTaperNote(asUser(caller))) return Response.json({ enabled: false });
  try {
    return Response.json(status(caller, await usedThisMonth(caller.userId)));
  } catch (err) {
    console.error("Taper note: couldn't read usage", err);
    return Response.json({ ...status(caller, 0), remaining: unlimited(caller) ? null : TAPER_AI_NOTES_PER_MONTH });
  }
}

// The trainer's rules for this type (Admin > Taper), or undefined for the file defaults.
async function ruleOverride(request, type) {
  try {
    const { data, error } = await getUserSupabase(request).from("taper_rules").select("rules").eq("event_type", type).maybeSingle();
    return error ? undefined : data?.rules;
  } catch {
    return undefined;
  }
}

// Body: { eventType, eventDate, programId, level, currentWeek, today }. Returns { note, remaining } or { error }.
export async function POST(request) {
  const caller = await getVerifiedUser(request);
  if (!caller) return unauthorized();
  if (!canUseTaperNote(asUser(caller))) return Response.json({ error: "Coach notes are coming soon." }, { status: 403 });
  if (!noteConfigured()) return Response.json({ error: "Coach notes aren't set up yet." }, { status: 503 });

  const body = await request.json().catch(() => null);
  const facts = noteFacts(body, body?.eventType ? await ruleOverride(request, body.eventType) : undefined);
  if (!facts) return Response.json({ error: "Add an upcoming event to a program first." }, { status: 400 });

  // Take one of this month's notes up front (two taps at once can't both slip through), and give
  // it back if the note doesn't come.
  const redis = getRedis();
  const key = taperNoteUsageKey(caller.userId, monthKey());
  let counted = false;
  if (!unlimited(caller)) {
    const used = await redis.incr(key);
    if (used === 1) await redis.expire(key, KEY_TTL_SECONDS);
    if (used > TAPER_AI_NOTES_PER_MONTH) {
      await redis.decr(key);
      return Response.json(
        { error: `You've used this month's ${TAPER_AI_NOTES_PER_MONTH} coach notes. More next month.`, remaining: 0 },
        { status: 429 }
      );
    }
    counted = true;
  }

  try {
    const note = await writeTaperNote(facts);
    const remaining = unlimited(caller) ? null : Math.max(0, TAPER_AI_NOTES_PER_MONTH - (await usedThisMonth(caller.userId)));
    return Response.json({ note, remaining });
  } catch (err) {
    if (counted) await redis.decr(key).catch(() => {});
    if (err instanceof NoteError) return Response.json({ error: err.message }, { status: err.status });
    console.error("Taper note failed", err);
    return Response.json({ error: "Couldn't get a note right now. Try again." }, { status: 500 });
  }
}
