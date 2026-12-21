// Server-only. The numbers behind /admin/analytics. Imported only from app/api/admin/analytics.
//
// Sources:
//   - Challenge records in Redis (who's in each challenge now, their logs, scores, finishes; where
//     they joined from), disputes and flags.
//   - challenge_join_agreements (every join, kept when a member leaves) and
//     challenge_suggestion_events (the program suggestion being shown / dismissed / joined), read as
//     the admin. Both need 20261221000000_challenge_analytics.sql; until it's run, `missing` says
//     which parts are incomplete and the rest still works.
//
// Definitions (also shown on the page):
//   Joined        members who joined (still in + left, when the join history is available)
//   Left          joined, then left before it ended
//   Completion    finished ÷ still in (goal reached / video or result submitted)
//   Never logged  still in with no log or result ÷ still in
//   Avg progress  goal challenges: share of the goal reached, capped at 100%; training: share of the
//                 target; one-result challenges: 100% once submitted. Averaged over members still in.
//   Drop-off      among members still in who didn't finish: the most common progress band, and the
//                 median day of the period their last log was on.
//   Repeat        goal challenges: members in a sport's week (or month) who also joined the next one.
// Challenges are in the date range when they start inside it.
import { getRedis, CHALLENGE_FLAGS_KEY, INVALID_RESULTS_KEY } from "@/app/lib/kv";
import { getAllParticipants, getChallenge, isFinished } from "@/app/lib/server/challengeStore";
import { getDisputes } from "@/app/lib/server/disputeStore";
import { goalSport, runDay } from "@/app/lib/runningGoals";
import { isTrainingChallenge, trainingProgress } from "@/app/lib/strengthChallenges";
import { challengeEndsAt, challengeStartsAt, isChallengeEnded } from "@/app/lib/challengeDates";
import { zonedDate } from "@/app/lib/challengeTimeZone";

const DAY_MS = 24 * 60 * 60 * 1000;
const PAGE = 1000;
const MAX_ROWS = 50_000;
const isMissing = (error) => ["PGRST205", "42P01", "42703", "PGRST204"].includes(error?.code);

const pad = (n) => String(n).padStart(2, "0");
const centralDay = (ms) => {
  const d = zonedDate(ms);
  return `${d.y}-${pad(d.m)}-${pad(d.d)}`;
};
// The Monday (YYYY-MM-DD) of the week a Central day falls in, or its month (YYYY-MM).
function bucketOf(day, granularity) {
  if (granularity === "month") return day.slice(0, 7);
  const t = new Date(`${day}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7));
  return t.toISOString().slice(0, 10);
}
const pct = (num, den) => (den > 0 ? Math.round((num / den) * 1000) / 10 : null);
const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

async function readAll(query) {
  const rows = [];
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    const { data, error } = await query().range(from, from + PAGE - 1);
    if (error) return { rows: null, error };
    rows.push(...data);
    if (data.length < PAGE) break;
  }
  return { rows, error: null };
}

// A goal challenge's title is its tier ("Weekly 20K Row", the same every period); any other
// challenge is its own tier.
const tierOf = (c) => c.title;
const sportLabel = (c) => (c.kind === "running-goal" ? goalSport(c)?.name || "Run" : isTrainingChallenge(c) ? "Training" : "—");

// 0–100: how far a member got.
function progressOf(challenge, p) {
  if (challenge.kind === "running-goal") return Math.min(100, ((p.score || 0) / challenge.goalAmount) * 100);
  if (isTrainingChallenge(challenge)) return trainingProgress(challenge, p.logs || [], p).percent;
  return p.score != null ? 100 : 0;
}
const hasLogged = (p) => (p.runs?.length || 0) > 0 || (p.logs?.length || 0) > 0 || p.score != null;
const BANDS = ["0%", "1–24%", "25–49%", "50–74%", "75–99%"];
const bandOf = (x) => (x <= 0 ? 0 : x < 25 ? 1 : x < 50 ? 2 : x < 75 ? 3 : 4);
// The 1-based day of the challenge a member last logged on.
function lastLogDay(challenge, p) {
  const days = [...(p.runs || []).map(runDay), ...(p.logs || []).map((l) => l.date)].filter(Boolean).sort();
  const start = challengeStartsAt(challenge);
  if (!days.length || !Number.isFinite(start)) return null;
  return Math.round((Date.parse(`${days.at(-1)}T00:00:00Z`) - Date.parse(`${centralDay(start)}T00:00:00Z`)) / DAY_MS) + 1;
}

// `supabase`: a client acting as the admin. `from`/`to`: YYYY-MM-DD (Central), inclusive.
export async function buildAnalytics({ supabase, from, to, granularity = "week", now = Date.now() }) {
  const missing = [];
  const fromMs = Date.parse(`${from}T00:00:00Z`) - DAY_MS; // generous; exact check below by Central day
  const toMs = Date.parse(`${to}T00:00:00Z`) + 2 * DAY_MS;

  const [participants, disputes, flagRecords, invalidRecords] = await Promise.all([
    getAllParticipants(),
    getDisputes().catch(() => []),
    getRedis().hgetall(CHALLENGE_FLAGS_KEY).then((r) => Object.values(r || {})),
    getRedis().hgetall(INVALID_RESULTS_KEY).then((r) => Object.values(r || {})),
  ]);

  const agreements = await readAll(() =>
    supabase.from("challenge_join_agreements").select("user_id, challenge_id, agreed_at, source, program_id").order("id")
  );
  if (agreements.error) {
    if (!isMissing(agreements.error)) console.error("Analytics: couldn't read join agreements", agreements.error);
    missing.push("joinHistory");
  }
  const events = await readAll(() =>
    supabase
      .from("challenge_suggestion_events")
      .select("user_id, program_id, challenge_category, event, challenge_id, created_at")
      .gte("created_at", new Date(fromMs).toISOString())
      .lt("created_at", new Date(toMs).toISOString())
      .order("id")
  );
  if (events.error) {
    if (!isMissing(events.error)) console.error("Analytics: couldn't read suggestion events", events.error);
    missing.push("suggestionEvents");
  }

  // --- per challenge -------------------------------------------------------------------------
  const inRange = (c) => {
    const start = challengeStartsAt(c);
    if (!Number.isFinite(start)) return false;
    const day = centralDay(start);
    return day >= from && day <= to;
  };
  const byChallenge = new Map(); // id -> { challenge, current: [p], joiners: Set }
  const entry = (id) => {
    if (!byChallenge.has(id)) {
      const challenge = getChallenge(id);
      if (!challenge || !inRange(challenge)) byChallenge.set(id, null);
      else byChallenge.set(id, { challenge, current: [], joiners: new Set(), fromSuggestion: new Set() });
    }
    return byChallenge.get(id);
  };
  for (const p of participants) {
    const e = entry(p.challengeId);
    if (!e) continue;
    e.current.push(p);
    e.joiners.add(p.userId);
    if (p.joinSource === "program_suggestion") e.fromSuggestion.add(p.userId);
  }
  for (const a of agreements.rows || []) {
    const e = entry(a.challenge_id);
    if (!e) continue;
    e.joiners.add(a.user_id);
    if (a.source === "program_suggestion") e.fromSuggestion.add(a.user_id);
  }

  const disputesBy = new Map();
  for (const d of disputes) disputesBy.set(d.challengeId, (disputesBy.get(d.challengeId) || 0) + 1);
  const upheldBy = new Map();
  for (const d of disputes) if (d.final?.outcome === "upheld") upheldBy.set(d.challengeId, (upheldBy.get(d.challengeId) || 0) + 1);
  const flaggedBy = new Map();
  for (const f of flagRecords) {
    const count = Math.max(f.flags?.length || 0, f.lastReview ? 1 : 0);
    if (count) flaggedBy.set(f.challengeId, (flaggedBy.get(f.challengeId) || 0) + 1);
  }
  const invalidBy = new Map();
  for (const r of invalidRecords) invalidBy.set(r.challengeId, (invalidBy.get(r.challengeId) || 0) + 1);

  const rows = [];
  for (const e of byChallenge.values()) {
    if (!e) continue;
    const { challenge: c, current } = e;
    const still = current.filter((p) => !p.disqualified);
    const finished = still.filter((p) => isFinished(c, p));
    const logged = still.filter(hasLogged);
    const progress = still.map((p) => progressOf(c, p));
    const notFinished = still.filter((p) => !isFinished(c, p));
    const bands = BANDS.map(() => 0);
    for (const p of notFinished) bands[bandOf(progressOf(c, p))] += 1;
    const topBand = notFinished.length ? bands.indexOf(Math.max(...bands)) : null;
    const lastDays = notFinished.map((p) => lastLogDay(c, p)).filter((d) => d != null);
    const ended = isChallengeEnded(c, now);
    rows.push({
      id: c.id,
      title: c.title,
      category: c.category,
      sport: sportLabel(c),
      tier: tierOf(c),
      period: c.custom ? "custom" : c.kind === "running-goal" ? c.period : c.cadence || (isTrainingChallenge(c) ? "training" : "monthly"),
      start: centralDay(challengeStartsAt(c)),
      end: centralDay(challengeEndsAt(c) - 1),
      status: ended ? "ended" : now < challengeStartsAt(c) ? "upcoming" : "open",
      joined: e.joiners.size,
      stillIn: still.length,
      left: Math.max(0, e.joiners.size - current.length),
      removed: current.length - still.length,
      finished: finished.length,
      completionRate: pct(finished.length, still.length),
      neverLogged: still.length - logged.length,
      neverLoggedRate: pct(still.length - logged.length, still.length),
      avgProgress: progress.length ? Math.round((progress.reduce((a, b) => a + b, 0) / progress.length) * 10) / 10 : null,
      dropOffBand: topBand == null ? null : BANDS[topBand],
      dropOffBands: bands,
      medianLastLogDay: median(lastDays),
      fromSuggestion: e.fromSuggestion.size,
      disputes: disputesBy.get(c.id) || 0,
      disputesUpheld: upheldBy.get(c.id) || 0,
      flaggedResults: flaggedBy.get(c.id) || 0,
      invalidResults: invalidBy.get(c.id) || 0,
    });
  }
  rows.sort((a, b) => b.start.localeCompare(a.start) || a.category.localeCompare(b.category) || a.title.localeCompare(b.title));

  // --- groups ----------------------------------------------------------------------------------
  function group(keyOf) {
    const map = new Map();
    for (const r of rows) {
      const key = keyOf(r);
      const g = map.get(key) || { key, challenges: 0, joined: 0, stillIn: 0, finished: 0, neverLogged: 0, progressSum: 0, progressN: 0, disputes: 0, flaggedResults: 0 };
      g.challenges += 1;
      g.joined += r.joined;
      g.stillIn += r.stillIn;
      g.finished += r.finished;
      g.neverLogged += r.neverLogged;
      if (r.avgProgress != null) {
        g.progressSum += r.avgProgress * r.stillIn;
        g.progressN += r.stillIn;
      }
      g.disputes += r.disputes;
      g.flaggedResults += r.flaggedResults;
      map.set(key, g);
    }
    return [...map.values()]
      .map(({ progressSum, progressN, ...g }) => ({
        ...g,
        completionRate: pct(g.finished, g.stillIn),
        neverLoggedRate: pct(g.neverLogged, g.stillIn),
        avgProgress: progressN ? Math.round((progressSum / progressN) * 10) / 10 : null,
      }))
      .sort((a, b) => b.joined - a.joined);
  }
  const byCategory = group((r) => r.category);
  // A tier is the same goal every period ("Weekly 20K Row"); other challenges are their own tier.
  const byTier = group((r) => `${r.category} · ${r.tier}`);

  // --- trends: joins and finishes per week/month, by category ----------------------------------
  const joinTimes = new Map(); // `${challengeId}:${userId}` -> ms
  for (const a of agreements.rows || []) joinTimes.set(`${a.challenge_id}:${a.user_id}`, Date.parse(a.agreed_at));
  for (const p of participants) if (!joinTimes.has(`${p.challengeId}:${p.userId}`)) joinTimes.set(`${p.challengeId}:${p.userId}`, Date.parse(p.joinedAt));
  const trend = new Map(); // bucket -> { bucket, joins: { category: n }, finishes: { category: n } }
  const bump = (bucket, kind, category) => {
    const t = trend.get(bucket) || { bucket, joins: {}, finishes: {} };
    t[kind][category] = (t[kind][category] || 0) + 1;
    trend.set(bucket, t);
  };
  for (const [key, ms] of joinTimes) {
    if (!Number.isFinite(ms)) continue;
    const day = centralDay(ms);
    if (day < from || day > to) continue;
    const c = getChallenge(key.slice(0, key.lastIndexOf(":")));
    if (c) bump(bucketOf(day, granularity), "joins", c.category);
  }
  for (const p of participants) {
    const c = getChallenge(p.challengeId);
    const at = Date.parse(p.finishedAt || p.completedAt || "");
    if (!c || !Number.isFinite(at) || !isFinished(c, p)) continue;
    const day = centralDay(at);
    if (day >= from && day <= to) bump(bucketOf(day, granularity), "finishes", c.category);
  }
  const trends = [...trend.values()].sort((a, b) => a.bucket.localeCompare(b.bucket));

  // --- repeat participants (goal challenges) ---------------------------------------------------
  // Periods each member joined, per sport + weekly/monthly: "row:weekly" -> userId -> Set(startDay)
  const periods = new Map();
  const periodStarts = new Map(); // series -> Set(startDay) seen with anyone in it
  const allJoins = [
    ...participants.map((p) => [p.challengeId, p.userId]),
    ...(agreements.rows || []).map((a) => [a.challenge_id, a.user_id]),
  ];
  for (const [challengeId, userId] of allJoins) {
    const c = getChallenge(challengeId);
    if (!c || c.kind !== "running-goal") continue;
    const series = `${c.sport || "run"}:${c.period}`;
    if (!periods.has(series)) periods.set(series, new Map());
    const users = periods.get(series);
    if (!users.has(userId)) users.set(userId, new Set());
    users.get(userId).add(c.startDay);
    if (!periodStarts.has(series)) periodStarts.set(series, new Set());
    periodStarts.get(series).add(c.startDay);
  }
  const nextStart = (startDay, period) => {
    const t = new Date(`${startDay}T00:00:00Z`);
    if (period === "weekly") t.setUTCDate(t.getUTCDate() + 7);
    else t.setUTCMonth(t.getUTCMonth() + 1);
    return t.toISOString().slice(0, 10);
  };
  const today = centralDay(now);
  const repeat = [];
  for (const [series, users] of periods) {
    const [sport, period] = series.split(":");
    let eligible = 0;
    let came = 0;
    let multi = 0;
    for (const starts of users.values()) {
      if (starts.size > 1) multi += 1;
      for (const s of starts) {
        if (s < from || s > to) continue;
        const next = nextStart(s, period);
        // Only count periods whose next one has opened for joining (it opens when this one starts).
        if (s > today) continue;
        eligible += 1;
        if (starts.has(next)) came += 1;
      }
    }
    const info = goalSport(sport);
    repeat.push({
      series: `${info?.category || ""} ${info?.name || sport} · ${period === "weekly" ? "Weekly" : "Monthly"}`,
      members: users.size,
      membersInSeveral: multi,
      eligible,
      joinedNext: came,
      repeatRate: pct(came, eligible),
    });
  }
  repeat.sort((a, b) => b.members - a.members);

  // --- program → challenge conversion ----------------------------------------------------------
  const conv = new Map(); // category -> { shownUsers, dismissedUsers, joinedUsers, joins, shownEvents }
  const cat = (category) => {
    if (!conv.has(category)) conv.set(category, { category, shownEvents: 0, shown: new Set(), dismissed: new Set(), joined: new Set(), joins: 0 });
    return conv.get(category);
  };
  for (const ev of events.rows || []) {
    const g = cat(ev.challenge_category);
    if (ev.event === "shown") {
      g.shownEvents += 1;
      g.shown.add(ev.user_id);
    } else if (ev.event === "dismissed") g.dismissed.add(ev.user_id);
  }
  // Joins from the suggestion: from the records (always there) plus the join history.
  const suggestionJoins = new Map(); // `${challengeId}:${userId}` -> { category, ms }
  for (const p of participants) {
    if (p.joinSource !== "program_suggestion") continue;
    const c = getChallenge(p.challengeId);
    if (c) suggestionJoins.set(`${p.challengeId}:${p.userId}`, { category: c.category, userId: p.userId, ms: Date.parse(p.joinedAt) });
  }
  for (const a of agreements.rows || []) {
    if (a.source !== "program_suggestion") continue;
    const c = getChallenge(a.challenge_id);
    if (c) suggestionJoins.set(`${a.challenge_id}:${a.user_id}`, { category: c.category, userId: a.user_id, ms: Date.parse(a.agreed_at) });
  }
  for (const j of suggestionJoins.values()) {
    const day = Number.isFinite(j.ms) ? centralDay(j.ms) : null;
    if (!day || day < from || day > to) continue;
    const g = cat(j.category);
    g.joins += 1;
    g.joined.add(j.userId);
  }
  const conversion = [...conv.values()].map((g) => ({
    category: g.category,
    shownEvents: g.shownEvents,
    membersShown: g.shown.size,
    membersDismissed: g.dismissed.size,
    membersJoined: g.joined.size,
    joins: g.joins,
    conversionRate: pct([...g.joined].filter((u) => g.shown.has(u)).length, g.shown.size),
  }));

  // --- totals ----------------------------------------------------------------------------------
  const sum = (k) => rows.reduce((a, r) => a + (r[k] || 0), 0);
  const totals = {
    challenges: rows.length,
    joined: sum("joined"),
    stillIn: sum("stillIn"),
    finished: sum("finished"),
    completionRate: pct(sum("finished"), sum("stillIn")),
    neverLoggedRate: pct(sum("neverLogged"), sum("stillIn")),
    disputes: sum("disputes"),
    flaggedResults: sum("flaggedResults"),
    fromSuggestion: sum("fromSuggestion"),
  };

  return { from, to, granularity, totals, rows, byCategory, byTier, trends, repeat, conversion, bands: BANDS, missing };
}
