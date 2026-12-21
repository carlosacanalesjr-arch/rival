// Server-only. Loads what Admin > Challenges saves into the registry (app/lib/challengeRegistry.js)
// so getChallenge() and every rule can see it:
//   custom_challenges      custom challenges (customChallenges.js builds them)
//   challenge_controls     pause / end early on code-made challenges (weekly Run, Strength, …)
//   challenge_templates    edits to the weekly/monthly templates (runningGoals.js GOAL_SPORTS and
//                          strengthChallenges.js COMPETITIVE_STRENGTH_TEMPLATES)
// Read with the public (anon) key, so row-level security decides: drafts and challenges that
// haven't gone live yet aren't returned. Cached for a few seconds per server instance; an admin save
// refreshes it right away on the instance that saved. Before the migration is run every table is
// missing, the registry stays empty, and challenges work exactly as before.
import { createClient } from "@supabase/supabase-js";
import { setChallengeData } from "@/app/lib/customChallenges";
import { applyGoalSportOverrides } from "@/app/lib/runningGoals";
import { applyCompetitiveOverrides, applyMaxRepOverrides } from "@/app/lib/strengthChallenges";
import { applyChallengePins } from "@/app/lib/challengeLayout";
import { applyDekaOverrides } from "@/app/lib/dekaTests";
import { applyWallBallOverrides } from "@/app/lib/hyroxWallBalls";

const TTL_MS = 15_000;
const MISSING = new Set(["PGRST205", "PGRST202", "42P01", "42883"]);
export const isMissingTable = (error) => MISSING.has(error?.code) || error?.status === 404;

let cache = { at: 0, promise: null };

function anonClient() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

async function readTable(client, table, columns) {
  try {
    const { data, error } = await client.from(table).select(columns);
    if (error) {
      if (!isMissingTable(error)) console.error(`Couldn't load ${table}`, error);
      return null;
    }
    return data || [];
  } catch (err) {
    console.error(`Couldn't load ${table}`, err);
    return null;
  }
}

// The template edits as { goal_sports: {...}, strength_competitive: {...} }.
export const templatesFromRows = (rows) => Object.fromEntries((rows || []).map((r) => [r.key, r.data || {}]));

export function applyTemplates(templates) {
  applyGoalSportOverrides(templates?.goal_sports || {});
  applyCompetitiveOverrides(templates?.strength_competitive || {});
  applyDekaOverrides(templates?.deka_tests || {});
  applyWallBallOverrides(templates?.hyrox_wall_balls || {});
  applyMaxRepOverrides(templates?.strength_max_tests || {});
  applyChallengePins(templates?.challenge_pins || {});
}

async function load() {
  const client = anonClient();
  const [rows, controls, templates] = await Promise.all([
    readTable(client, "custom_challenges", "id, def, visibility, publish_at, paused, hidden, ended_early_at"),
    readTable(client, "challenge_controls", "challenge_id, paused, hidden, ended_early_at"),
    readTable(client, "challenge_templates", "key, data"),
  ]);
  // A table that couldn't be read keeps what was loaded before (null), so a blip doesn't make
  // custom challenges vanish mid-request.
  if (rows !== null || controls !== null) setChallengeData({ rows: rows || [], controls: controls || [] });
  if (templates !== null) applyTemplates(templatesFromRows(templates));
}

// Call at the top of any route that looks challenges up. Never throws.
export async function loadChallengeDefinitions({ force = false } = {}) {
  const now = Date.now();
  if (!force && cache.promise && now - cache.at < TTL_MS) return cache.promise;
  cache = {
    at: now,
    promise: load().catch((err) => {
      console.error("Couldn't load custom challenges", err);
    }),
  };
  return cache.promise;
}

export const invalidateChallengeDefinitions = () => loadChallengeDefinitions({ force: true });
