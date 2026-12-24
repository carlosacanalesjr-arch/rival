import { cleanSafetyConfig, SAFETY_MIGRATION } from "@/app/lib/safetyPrep";
import { cleanReadyConfig, saveableReadyConfig } from "@/app/lib/readyTest";
import { cleanSimsConfig } from "@/app/lib/hyroxSims";
import { cleanGuideVideos, cleanYouTubeUrl, GUIDE_VIDEOS_MIGRATION, guideKey } from "@/app/lib/guideVideos";
import { catalogForAdmin, cleanCatalogSettings, currentCatalogChallenges, mergeCatalogSettings } from "@/app/lib/testCatalog";
import { cleanHomeSportMap, DEFAULT_HOME_SPORT_MAP } from "@/app/lib/homeSports";
import { randomBytes } from "node:crypto";
import { getVerifiedUser, getUserSupabase } from "@/app/lib/server/auth";
import { getAllParticipants, getChallenge } from "@/app/lib/server/challengeStore";
import {
  invalidateChallengeDefinitions,
  isMissingTable,
  loadChallengeDefinitions,
} from "@/app/lib/server/customChallengeStore";
import {
  breakingChanges,
  buildCustomChallenges,
  CUSTOM_ID_PATTERN,
  normalizeDef,
  publishAtMs,
} from "@/app/lib/customChallenges";
import { currentHyroxTestChallenges } from "@/app/lib/hyroxTests";
import { cleanDekaSettings, currentDekaTestChallenges, mergeDekaSettings } from "@/app/lib/dekaTests";
import { cleanWallBallSettings, currentWallBallChallenges, mergeWallBallSettings } from "@/app/lib/hyroxWallBalls";
import { challengeControl, registeredChallenges } from "@/app/lib/challengeRegistry";
import { challenges as seedChallenges } from "@/app/lib/mockData";
import {
  cleanGoalSportOverride,
  currentRunningGoalChallenges,
  DEFAULT_GOAL_SPORTS,
  GOAL_SPORTS,
  nextRunningGoalChallenges,
} from "@/app/lib/runningGoals";
import { cleanPins } from "@/app/lib/challengeLayout";
import {
  cleanMaxRepSettings,
  mergeMaxRepSettings,
  cleanCompetitiveOverride,
  COMPETITIVE_STRENGTH_TEMPLATES,
  currentCompetitiveStrengthChallenges,
  DEFAULT_COMPETITIVE_TEMPLATES,
  isTrainingChallenge,
} from "@/app/lib/strengthChallenges";
import { challengeEndsAt, challengeStartsAt } from "@/app/lib/challengeDates";

export const dynamic = "force-dynamic";

// Admin > Challenges (/admin/challenges). Admin (trainer) accounts only; the database checks that
// again (row-level security on custom_challenges, challenge_controls and challenge_templates).
//
// GET                       everything the page shows: custom challenges (drafts too), the
//                           code-made ones (this and next week/month, monthly Strength, and any
//                           older one with members), member counts, statuses and the templates.
// GET ?codes=<custom id>    that challenge's join codes.
// POST { action, ... }
//   save       { id?, def, confirmBreaking? }  create or update a custom challenge
//   control    { id, paused?, hidden?, endEarly? }  any challenge (custom or code-made)
//   delete     { id }  a custom challenge nobody has joined
//   templates  { goalSports, competitive, confirmBreaking? }  edit the weekly/monthly templates
//   codes      { id, count, code?, fields }  create join codes for a code-only challenge
//   test-settings { key: "deka_tests" | "hyrox_wall_balls", group?, patch }  movement standards,
//                ball weights and targets (app/lib/dekaTests.js, app/lib/hyroxWallBalls.js)
//   deka       { movementStandard }  the DEKA sit-up throws' movement standard
//   test-settings { key: "strength_max_tests", group: "air-squats" | "burpees", patch }  the
//                Max Air Squats / Max Burpees movement standards (app/lib/strengthChallenges.js)
//   pins       { ids }  challenges pinned to the top of their section (app/lib/challengeLayout.js)
//   home-sports { map } | { reset: true }  Home's categories for each sport (app/lib/homeSports.js)
//
// Before the migration is run, GET still lists the code-made challenges (with `ready: false`) and
// every POST answers 503 with what to run.

const NOT_READY = "Run supabase/migrations/20270101000000_challenge_builder.sql in Supabase first.";

const forbidden = () => Response.json({ error: "Forbidden" }, { status: 403 });
const notReady = () => Response.json({ error: NOT_READY, ready: false }, { status: 503 });
const bad = (error, extra = {}, status = 400) => Response.json({ error, ...extra }, { status });

async function admin(request) {
  await loadChallengeDefinitions();
  const caller = await getVerifiedUser(request);
  return caller?.isAdmin ? caller : null;
}

// Members per challenge id.
async function participantCounts() {
  const counts = new Map();
  for (const p of await getAllParticipants()) {
    if (!p?.challengeId) continue;
    counts.set(p.challengeId, (counts.get(p.challengeId) || 0) + 1);
  }
  return counts;
}

function statusOf(c, now) {
  if (c.visibility === "draft") return "draft";
  if (c.custom && Number.isFinite(c.publishAt) && now < c.publishAt) return "scheduled";
  const start = challengeStartsAt(c);
  const end = challengeEndsAt(c);
  if (end != null && now >= end) return "ended";
  if (c.hidden) return "hidden";
  if (c.paused) return "paused";
  if (start != null && now < start) return "upcoming";
  return "live";
}

const sourceOf = (c) =>
  c.kind === "running-goal" ? c.period : c.kind === "strength-competitive" ? "monthly" : "seed";

function autoSummary(c, counts, now) {
  const control = challengeControl(c.id);
  return {
    id: c.id,
    title: c.title,
    category: c.category,
    kind: c.kind,
    source: sourceOf(c),
    startsAt: challengeStartsAt(c),
    endsAt: challengeEndsAt(c),
    participants: counts.get(c.id) || 0,
    paused: Boolean(c.paused),
    hidden: Boolean(c.hidden),
    endedEarly: Boolean(control?.endedEarlyAt),
    status: statusOf(c, now),
  };
}

function customSummary(row, counts, now) {
  const built = buildCustomChallenges(row);
  const list = Array.isArray(built) ? [] : built.challenges;
  const first = list[0];
  const tiers = list.map((c) => ({ id: c.id, label: c.tierLabel || c.goal, participants: counts.get(c.id) || 0 }));
  const status = first
    ? statusOf({ ...first, visibility: row.visibility, publishAt: row.publish_at ? Date.parse(row.publish_at) : null }, now)
    : row.visibility === "draft"
      ? "draft"
      : "invalid";
  return {
    id: row.id,
    def: row.def,
    visibility: row.visibility,
    publishAt: row.publish_at,
    paused: row.paused,
    hidden: row.hidden,
    endedEarlyAt: row.ended_early_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    title: row.def?.title || "(untitled)",
    category: row.def?.category || row.category,
    type: row.def?.type,
    startsAt: first?.startsAt ?? (row.starts_at ? Date.parse(row.starts_at) : null),
    endsAt: first?.endsAt ?? (row.ends_at ? Date.parse(row.ends_at) : null),
    tiers,
    participants: tiers.reduce((sum, t) => sum + t.participants, 0),
    status,
  };
}

function autoChallenges(counts) {
  const seen = new Map();
  const add = (c) => c && !c.custom && !seen.has(c.id) && seen.set(c.id, c);
  for (const c of seedChallenges) add(getChallenge(c.id));
  for (const c of [...currentRunningGoalChallenges(), ...nextRunningGoalChallenges(), ...currentCompetitiveStrengthChallenges(), ...currentHyroxTestChallenges(), ...currentDekaTestChallenges(), ...currentWallBallChallenges(), ...currentCatalogChallenges()]) {
    add(getChallenge(c.id));
  }
  // Older (or retired-tier) challenges that still have members.
  for (const id of counts.keys()) {
    if (!seen.has(id)) add(getChallenge(id));
  }
  return [...seen.values()];
}

function templatesPayload(saved) {
  return {
    goalSports: { defaults: DEFAULT_GOAL_SPORTS, current: GOAL_SPORTS, saved: saved?.goal_sports || {} },
    competitive: {
      defaults: DEFAULT_COMPETITIVE_TEMPLATES,
      current: COMPETITIVE_STRENGTH_TEMPLATES,
      saved: saved?.strength_competitive || {},
    },
    // DEKA (movement standards, Dead Ball weights) and HYROX Wall Balls (division weights and
    // targets, movement standard): saved with the "test-settings" action.
    tests: {
      deka_tests: cleanDekaSettings(saved?.deka_tests || {}),
      hyrox_wall_balls: cleanWallBallSettings(saved?.hyrox_wall_balls || {}),
      strength_max_tests: cleanMaxRepSettings(saved?.strength_max_tests || {}),
      challenge_tests: cleanCatalogSettings(saved?.challenge_tests || {}),
      // Safety Prep agencies, assessments, badge thresholds and the step test (safetyPrep.js).
      safety_prep: cleanSafetyConfig(saved?.safety_prep || {}),
      // The Kairos Ready Test (readyTest.js) and the HYROX sims (hyroxSims.js).
      kairos_ready: cleanReadyConfig(saved?.kairos_ready || {}),
      hyrox_sims: cleanSimsConfig(saved?.hyrox_sims || {}),
    },
    // The format picker (app/lib/challengeFormats.js): every movement with formats, the
    // competitive / personal mode each gets by the rule (challengeRules.js), and which are off.
    formats: formatsForAdmin(saved?.challenge_tests?.formatsOff || {}),
    // The new tests' movements (standards, equipment) and Olympic Weightlifting complexes.
    catalog: catalogForAdmin(),
    pins: cleanPins(saved?.challenge_pins || {}).ids,
    // Guide videos (app/lib/guideVideos.js): { <challenge id without its month>: YouTube link }.
    guideVideos: cleanGuideVideos(saved?.guide_videos || {}).videos,
    // Home by sport (app/lib/homeSports.js): saved with the "home-sports" action.
    homeSports: { defaults: DEFAULT_HOME_SPORT_MAP, current: cleanHomeSportMap(saved?.home_sport_map || null) },
  };
}

async function readRows(supabase) {
  const { data, error } = await supabase
    .from("custom_challenges")
    .select("id, def, visibility, publish_at, paused, hidden, ended_early_at, category, starts_at, ends_at, created_at, updated_at")
    .order("created_at", { ascending: false });
  if (error) {
    if (isMissingTable(error)) return null;
    throw error;
  }
  return data || [];
}

async function readTemplates(supabase) {
  const { data, error } = await supabase.from("challenge_templates").select("key, data");
  if (error) return isMissingTable(error) ? null : Promise.reject(error);
  return Object.fromEntries((data || []).map((r) => [r.key, r.data || {}]));
}

export async function GET(request) {
  if (!(await admin(request))) return forbidden();
  const supabase = getUserSupabase(request);
  const params = new URL(request.url).searchParams;

  const codesFor = params.get("codes");
  if (codesFor) {
    if (!CUSTOM_ID_PATTERN.test(codesFor)) return bad("Join codes are for custom challenges.");
    const { data, error } = await supabase
      .from("access_codes")
      .select("id, code, uses, max_uses, active, valid_from, valid_until, one_per_person, note, created_at")
      .eq("kind", "challenge_access")
      .eq("challenge_id", codesFor)
      .order("created_at", { ascending: false })
      .limit(500);
    if (error) {
      if (isMissingTable(error) || error.code === "42703") return Response.json({ codes: [], ready: false });
      console.error("Couldn't load join codes", error);
      return bad("Couldn't load the join codes.", {}, 502);
    }
    return Response.json({ codes: data || [], ready: true });
  }

  try {
    const now = Date.now();
    const counts = await participantCounts();
    const [rows, saved] = await Promise.all([readRows(supabase), readTemplates(supabase)]);
    return Response.json({
      ready: rows !== null,
      now,
      custom: (rows || []).map((r) => customSummary(r, counts, now)),
      auto: autoChallenges(counts).map((c) => autoSummary(c, counts, now)),
      templates: templatesPayload(saved),
    });
  } catch (err) {
    console.error("Couldn't load Admin > Challenges", err);
    return bad("Couldn't load challenges. Try again.", {}, 502);
  }
}

// ---------------------------------------------------------------------------------------------

const newId = () => {
  const alphabet = "abcdefghijkmnpqrstuvwxyz23456789";
  return `cc-${[...randomBytes(10)].map((b) => alphabet[b % alphabet.length]).join("")}`;
};

function rowFields(def, previous) {
  let publishAt = null;
  if (def.visibility === "live") {
    // Already live: keep when it went live. Otherwise now.
    const before = previous?.publish_at ? Date.parse(previous.publish_at) : null;
    publishAt = previous?.visibility !== "draft" && before != null && before <= Date.now() ? previous.publish_at : new Date().toISOString();
  } else if (def.visibility === "scheduled") {
    publishAt = new Date(publishAtMs(def)).toISOString();
  }
  const built = buildCustomChallenges({ id: previous?.id || "cc-preview00", def, visibility: def.visibility });
  const first = Array.isArray(built) ? null : built.challenges[0];
  return {
    def,
    visibility: def.visibility,
    publish_at: publishAt,
    category: def.category,
    starts_at: first ? new Date(first.startsAt).toISOString() : null,
    ends_at: first ? new Date(first.plannedEndsAt).toISOString() : null,
  };
}

async function saveCustom(supabase, body) {
  const { def, errors } = normalizeDef(body.def);
  if (errors.length) return bad(errors[0], { errors });

  if (!body.id) {
    const id = newId();
    const { data, error } = await supabase.from("custom_challenges").insert({ id, ...rowFields(def, null) }).select("id").single();
    if (error) throw error;
    return Response.json({ ok: true, id: data.id });
  }

  if (!CUSTOM_ID_PATTERN.test(body.id)) return bad("Unknown challenge.");
  const { data: previous, error: readError } = await supabase
    .from("custom_challenges")
    .select("id, def, visibility, publish_at, paused, hidden, ended_early_at")
    .eq("id", body.id)
    .maybeSingle();
  if (readError) throw readError;
  if (!previous) return bad("That challenge doesn't exist any more.", {}, 404);

  // Members already in it?
  const counts = await participantCounts();
  const before = buildCustomChallenges(previous);
  const beforeIds = Array.isArray(before) ? [previous.id] : before.challenges.map((c) => c.id);
  const members = beforeIds.reduce((sum, id) => sum + (counts.get(id) || 0), 0);
  if (members > 0) {
    if (previous.def?.type !== def.type) {
      return bad(`${members} member${members === 1 ? " is" : "s are"} in this challenge, so its type can't change. Duplicate it instead.`, {}, 409);
    }
    // A tier with members can't be taken away (their records would have nowhere to go).
    const after = buildCustomChallenges({ ...previous, def });
    const afterIds = new Set(Array.isArray(after) ? [] : after.challenges.map((c) => c.id));
    const stranded = beforeIds.filter((id) => (counts.get(id) || 0) > 0 && !afterIds.has(id));
    if (stranded.length) {
      return bad("A tier members are in can't be removed or changed. Keep it, or duplicate the challenge instead.", { stranded }, 409);
    }
    const breaking = breakingChanges(previous.def, def);
    if (breaking.length && body.confirmBreaking !== true) {
      return Response.json(
        { error: "This change affects members already in it.", breaking, participants: members, needsConfirm: true },
        { status: 409 },
      );
    }
  }

  const { error } = await supabase.from("custom_challenges").update(rowFields(def, previous)).eq("id", previous.id);
  if (error) throw error;
  return Response.json({ ok: true, id: previous.id });
}

// Pause / resume, hide / show, end early. Custom challenges keep these on their own row; code-made
// ones in challenge_controls.
async function control(supabase, body) {
  const id = typeof body.id === "string" ? body.id : "";
  // A custom challenge with tiers is registered per tier: use its first tier for the dates.
  const challenge = getChallenge(id) || registeredChallenges().find((c) => c.customId === id) || null;
  const isCustom = CUSTOM_ID_PATTERN.test(id) || Boolean(challenge?.custom);
  const customId = challenge?.customId || (CUSTOM_ID_PATTERN.test(id) ? id : null);
  if (!challenge && !isCustom) return bad("Unknown challenge.", {}, 404);

  const changes = {};
  if (typeof body.paused === "boolean") changes.paused = body.paused;
  if (typeof body.hidden === "boolean") changes.hidden = body.hidden;
  if (body.endEarly === true) {
    const now = Date.now();
    if (challenge) {
      const start = challengeStartsAt(challenge);
      const end = challengeEndsAt(challenge);
      if (end != null && now >= end) return bad("It has already ended.");
      if (start != null && now < start) return bad("It hasn't started yet. Pause or hide it instead.");
    }
    changes.ended_early_at = new Date(now).toISOString();
  }
  if (body.endEarly === false) changes.ended_early_at = null;
  if (!Object.keys(changes).length) return bad("Nothing to change.");

  if (isCustom) {
    if (!customId) return bad("Unknown challenge.", {}, 404);
    const { data, error } = await supabase.from("custom_challenges").update(changes).eq("id", customId).select("id");
    if (error) throw error;
    if (!data?.length) return bad("That challenge doesn't exist any more.", {}, 404);
  } else {
    const current = challengeControl(id) || {};
    const row = {
      challenge_id: id,
      paused: changes.paused ?? Boolean(current.paused),
      hidden: changes.hidden ?? Boolean(current.hidden),
      ended_early_at:
        "ended_early_at" in changes
          ? changes.ended_early_at
          : Number.isFinite(current.endedEarlyAt)
            ? new Date(current.endedEarlyAt).toISOString()
            : null,
      updated_at: new Date().toISOString(),
    };
    const { error } = await supabase.from("challenge_controls").upsert(row, { onConflict: "challenge_id" });
    if (error) throw error;
  }
  return Response.json({ ok: true });
}

async function remove(supabase, body) {
  if (!CUSTOM_ID_PATTERN.test(body.id || "")) return bad("Only custom challenges can be deleted.");
  const { data: row, error: readError } = await supabase
    .from("custom_challenges")
    .select("id, def, visibility, publish_at, paused, hidden, ended_early_at")
    .eq("id", body.id)
    .maybeSingle();
  if (readError) throw readError;
  if (!row) return Response.json({ ok: true });
  const counts = await participantCounts();
  const built = buildCustomChallenges(row);
  const ids = Array.isArray(built) ? [row.id] : built.challenges.map((c) => c.id);
  if (ids.some((id) => counts.get(id))) return bad("Members have joined it. End it early or hide it instead.", {}, 409);
  const { error } = await supabase.from("custom_challenges").delete().eq("id", row.id);
  if (error) throw error;
  return Response.json({ ok: true });
}

// ---------------------------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------------------------
const union = (...lists) => [...new Set(lists.flat().filter((x) => Number.isFinite(x)))].sort((a, b) => a - b);

// What would change for members already in this / next week's or month's challenges.
function templateWarnings(goalSports, competitive, counts) {
  const warnings = [];
  const live = [...currentRunningGoalChallenges(), ...nextRunningGoalChallenges()];
  for (const [key, next] of Object.entries(goalSports)) {
    const sport = GOAL_SPORTS[key];
    if (!sport) continue;
    const members = live.filter((c) => c.sport === key).reduce((sum, c) => sum + (counts.get(c.id) || 0), 0);
    if (!members) continue;
    if (next.unit && next.unit !== sport.unit) {
      warnings.push(`${sport.name}: changing the unit changes what ${members} member${members === 1 ? "'s" : "s'"} logged numbers mean.`);
    }
    if (next.maxPerLog != null && next.maxPerLog < sport.maxPerLog) {
      warnings.push(`${sport.name}: a lower max per log only applies to new logs.`);
    }
  }
  const months = currentCompetitiveStrengthChallenges();
  for (const t of COMPETITIVE_STRENGTH_TEMPLATES) {
    const next = competitive[t.key];
    if (!next) continue;
    const members = months.filter((c) => c.id.startsWith(`strength-${t.key}`)).reduce((sum, c) => sum + (counts.get(c.id) || 0), 0);
    if (members && next.seconds != null && next.seconds !== t.seconds) {
      warnings.push(`${t.title}: the time limit changes for ${members} member${members === 1 ? "" : "s"} already in this or next month's challenge.`);
    }
  }
  return warnings;
}

async function saveTemplates(supabase, body) {
  const goalSports = {};
  for (const key of Object.keys(DEFAULT_GOAL_SPORTS)) {
    const raw = body.goalSports?.[key];
    if (!raw) continue;
    const clean = cleanGoalSportOverride(key, raw) || {};
    // Tiers taken out (of what's offered now) are kept as retired, so challenges members already
    // joined keep working.
    for (const [field, retired] of [["weekly", "retiredWeekly"], ["monthly", "retiredMonthly"]]) {
      const nextTiers = clean[field] || DEFAULT_GOAL_SPORTS[key][field];
      const before = union(GOAL_SPORTS[key][field] || [], GOAL_SPORTS[key][retired] || []);
      const keep = before.filter((x) => !nextTiers.includes(x));
      if (keep.length) clean[retired] = keep;
      else delete clean[retired];
    }
    goalSports[key] = clean;
  }
  const competitive = {};
  for (const t of DEFAULT_COMPETITIVE_TEMPLATES) {
    const raw = body.competitive?.[t.key];
    if (raw) competitive[t.key] = cleanCompetitiveOverride(raw) || {};
  }

  const warnings = templateWarnings(goalSports, competitive, await participantCounts());
  if (warnings.length && body.confirmBreaking !== true) {
    return Response.json({ error: "This change affects members already in a challenge.", breaking: warnings, needsConfirm: true }, { status: 409 });
  }

  const updatedAt = new Date().toISOString();
  const { error } = await supabase.from("challenge_templates").upsert(
    [
      { key: "goal_sports", data: goalSports, updated_at: updatedAt },
      { key: "strength_competitive", data: competitive, updated_at: updatedAt },
    ],
    { onConflict: "key" },
  );
  if (error) throw error;
  return Response.json({ ok: true });
}

// The DEKA and HYROX Wall Ball tests' settings (movement standards, ball weights, targets). Merged
// into what's saved, so the challenge page's movement standard editor and Admin > Challenges >
// Templates never overwrite each other's fields. "deka_tests" needs
// 20270103000000_deka_video_retention.sql and "hyrox_wall_balls" 20270104000000_wall_balls_dead_ball.sql
// (before them, the table's check refuses the key).
const MAX_TESTS_MIGRATION = "20270106000000_strength_max_tests_and_pins.sql";
const TEST_SETTINGS = {
  deka_tests: { merge: (current, body) => mergeDekaSettings(current, body.group, body.patch), migration: "20270103000000_deka_video_retention.sql" },
  hyrox_wall_balls: { merge: (current, body) => mergeWallBallSettings(current, body.patch), migration: "20270104000000_wall_balls_dead_ball.sql" },
  strength_max_tests: { merge: (current, body) => mergeMaxRepSettings(current, body.group, body.patch), migration: MAX_TESTS_MIGRATION },
  // The new tests, formats switched off and Olympic Weightlifting complexes (testCatalog.js).
  challenge_tests: { merge: (current, body) => mergeCatalogSettings(current, body.group, body.patch), migration: "20270109000000_challenge_tests.sql" },
  // Safety Prep: the whole setup at once ({ patch: { config } }), Admin > Safety Prep.
  safety_prep: { merge: (current, body) => cleanSafetyConfig(body.patch.config ?? current), migration: SAFETY_MIGRATION },
  // Admin > Kairos Ready and Admin > HYROX Sims: the whole setup at once ({ patch: { config } }).
  kairos_ready: { merge: (current, body) => saveableReadyConfig(body.patch.config ?? current), migration: GUIDE_VIDEOS_MIGRATION },
  hyrox_sims: { merge: (current, body) => cleanSimsConfig(body.patch.config ?? current), migration: GUIDE_VIDEOS_MIGRATION },
};

// Every movement that has formats, for the format switches: the older families (their formats are
// fixed ids) and the catalog's. One month's challenges per movement are enough to list them.
function formatsForAdmin(formatsOff) {
  const groups = new Map();
  const month = [...currentCompetitiveStrengthChallenges(), ...currentHyroxTestChallenges(), ...currentDekaTestChallenges(), ...currentWallBallChallenges(), ...currentCatalogChallenges()];
  // Each movement's earliest month listed (this month's, or next month's before it starts).
  const first = new Map();
  for (const c of month) if (c.formatGroup && !(first.get(c.formatGroup.base) <= c.startDay)) first.set(c.formatGroup.base, c.startDay);
  for (const c of month) {
    if (!c.formatGroup || c.startDay !== first.get(c.formatGroup.base)) continue;
    const g = c.formatGroup;
    if (!groups.has(g.base)) groups.set(g.base, { base: g.base, name: g.movementName, category: c.category, formats: [] });
    groups.get(g.base).formats.push({
      key: g.formatKey,
      label: g.label,
      order: g.order,
      mode: isTrainingChallenge(c) ? "personal" : "competitive",
      on: !(formatsOff[g.base] || []).includes(g.formatKey),
    });
  }
  return [...groups.values()].map((g) => ({ ...g, formats: g.formats.sort((a, b) => a.order - b.order) }));
}

// Pinned challenges (app/lib/challengeLayout.js), in order. Needs MAX_TESTS_MIGRATION (before it,
// the table's check refuses the key).
async function savePins(supabase, body) {
  const data = cleanPins({ ids: body.ids });
  const { error } = await supabase
    .from("challenge_templates")
    .upsert({ key: "challenge_pins", data, updated_at: new Date().toISOString() }, { onConflict: "key" });
  if (error?.code === "23514") return bad(`Run supabase/migrations/${MAX_TESTS_MIGRATION} in Supabase first.`, { ready: false }, 503);
  if (error) throw error;
  return Response.json({ ok: true, pins: data.ids });
}

// One challenge's guide video: { id, url } (url "" removes it). Only YouTube links.
async function saveGuideVideo(supabase, body) {
  const key = guideKey(body.id);
  if (!key || key.length > 120) return bad("Pick a challenge.");
  const url = body.url ? cleanYouTubeUrl(body.url) : "";
  if (body.url && !url) return bad("Paste a YouTube video link (youtube.com/watch?v=… or youtu.be/…).");
  const { data: row, error: readError } = await supabase.from("challenge_templates").select("data").eq("key", "guide_videos").maybeSingle();
  if (readError && !isMissingTable(readError)) throw readError;
  const videos = { ...cleanGuideVideos(row?.data || {}).videos };
  if (url) videos[key] = url;
  else delete videos[key];
  const data = { videos };
  const { error } = await supabase
    .from("challenge_templates")
    .upsert({ key: "guide_videos", data, updated_at: new Date().toISOString() }, { onConflict: "key" });
  if (error?.code === "23514") return bad(`Run supabase/migrations/${GUIDE_VIDEOS_MIGRATION} in Supabase first.`, { ready: false }, 503);
  if (error) throw error;
  return Response.json({ ok: true, guideVideos: videos });
}

// Which challenge categories Home shows for each sport (app/lib/homeSports.js). Needs
// HOME_SPORTS_MIGRATION (before it, the table's check refuses the key).
const HOME_SPORTS_MIGRATION = "20270107000000_friends_feed_and_home_sports.sql";
async function saveHomeSports(supabase, body) {
  const data = body.reset ? DEFAULT_HOME_SPORT_MAP : cleanHomeSportMap(body.map);
  const { error } = await supabase
    .from("challenge_templates")
    .upsert({ key: "home_sport_map", data, updated_at: new Date().toISOString() }, { onConflict: "key" });
  if (error?.code === "23514") return bad(`Run supabase/migrations/${HOME_SPORTS_MIGRATION} in Supabase first.`, { ready: false }, 503);
  if (error) throw error;
  return Response.json({ ok: true, map: cleanHomeSportMap(data) });
}

async function saveTestSettings(supabase, body) {
  const kind = TEST_SETTINGS[body.key];
  if (!kind || !body.patch || typeof body.patch !== "object") return bad("Unknown test settings.");
  const { data: row, error: readError } = await supabase.from("challenge_templates").select("data").eq("key", body.key).maybeSingle();
  if (readError) throw readError;
  const data = kind.merge(row?.data || {}, body);
  // The table holds at most 64 KB per key.
  if (JSON.stringify(data).length > 60000) return bad("That's too much to save at once. Remove some points table rows or agencies.");
  const { error } = await supabase
    .from("challenge_templates")
    .upsert({ key: body.key, data, updated_at: new Date().toISOString() }, { onConflict: "key" });
  if (error?.code === "23514") return bad(`Run supabase/migrations/${kind.migration} in Supabase first.`, { ready: false }, 503);
  if (error) throw error;
  return Response.json({ ok: true, data });
}

async function createCodes(supabase, body) {
  const id = body.id;
  if (!CUSTOM_ID_PATTERN.test(id || "")) return bad("Join codes are for custom challenges.");
  const count = Math.round(Number(body.count) || 1);
  const code = typeof body.code === "string" && body.code.trim() ? body.code.trim() : null;
  const f = body.fields || {};
  const fields = {
    valid_from: f.validFrom || "",
    valid_until: f.validUntil || "",
    max_uses: f.maxUses ? String(Math.max(1, Math.round(Number(f.maxUses)))) : "",
    one_per_person: f.onePerPerson !== false,
    note: typeof f.note === "string" ? f.note.slice(0, 200) : "",
  };
  const { data, error } = await supabase.rpc("admin_create_challenge_codes", {
    p_challenge: id,
    p_fields: fields,
    p_code: code,
    p_count: code ? 1 : Math.min(500, Math.max(1, count)),
  });
  if (error) {
    if (isMissingTable(error)) {
      return bad("Join codes need the access codes migration (20261225000000_access_codes.sql), then the challenge builder one run again.", {}, 503);
    }
    if (["23505", "22023"].includes(error.code)) return bad(error.message);
    throw error;
  }
  return Response.json({ ok: true, codes: data?.codes || [] });
}

export async function POST(request) {
  if (!(await admin(request))) return forbidden();
  const body = (await request.json().catch(() => null)) || {};
  const supabase = getUserSupabase(request);
  try {
    let response;
    switch (body.action) {
      case "save":
        response = await saveCustom(supabase, body);
        break;
      case "control":
        response = await control(supabase, body);
        break;
      case "delete":
        response = await remove(supabase, body);
        break;
      case "templates":
        response = await saveTemplates(supabase, body);
        break;
      case "codes":
        return await createCodes(supabase, body);
      case "test-settings":
        response = await saveTestSettings(supabase, body);
        break;
      case "pins":
        response = await savePins(supabase, body);
        break;
      case "guide-video":
        response = await saveGuideVideo(supabase, body);
        break;
      case "home-sports":
        response = await saveHomeSports(supabase, body);
        break;
      // The sit-up throws' movement standard (the challenge page's editor before there were others).
      case "deka":
        response = await saveTestSettings(supabase, { key: "deka_tests", group: "situp-throws", patch: { movementStandard: body.movementStandard } });
        break;
      default:
        return bad("Unknown action.");
    }
    if (response.ok) await invalidateChallengeDefinitions();
    return response;
  } catch (err) {
    if (isMissingTable(err)) return notReady();
    // Some servers answer a write to a missing table with a bare 404: check the table is there.
    if ((await readRows(supabase).catch(() => [])) === null) return notReady();
    console.error(`Admin > Challenges ${body.action} failed`, err);
    return bad(err?.message ? `Couldn't save: ${err.message}` : "Couldn't save. Try again.", {}, 502);
  }
}
