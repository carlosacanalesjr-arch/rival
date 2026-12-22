// Custom challenges made in Admin > Challenges, and the admin's controls on every challenge. No
// "use client": the server (which enforces every rule) and the app share it.
//
// A custom challenge is stored as one row of custom_challenges
// (supabase/migrations/20270101000000_challenge_builder.sql): its settings in `def` (below), plus
// `visibility`, `publish_at`, `paused` and `ended_early_at`. It is turned into the same kind of
// challenge object the code-made ones are, so joining, the welcome screen, pending points, the tier
// rule, notifications, disputes and analytics all work the same way:
//
//   type          becomes            how members take part
//   goal          a goal challenge   log sessions that add up to the goal (like the weekly Run)
//   max_effort    a video challenge  one result with a video (like Max Push-Ups in 1 Minute)
//   time_trial    a result challenge one time, fastest first (photo, video or no proof)
//   training      a training one     log progress toward a target, badge only, no leaderboard
//
// A goal challenge with tiers is one challenge per tier (ids "<id>-<amount>"), and like the weekly
// Run a member can be in only one tier (switching is allowed until it starts).

import { MAX_EFFORT_SECONDS, customCompetitionProblem } from "@/app/lib/challengeRules";
import { CHALLENGE_CATEGORIES } from "@/app/lib/challengeCategories";
import { centralInputToMs, zonedDate } from "@/app/lib/challengeTimeZone";
import { replaceRegistry, withControls } from "@/app/lib/challengeRegistry";
import { formatTenths } from "@/app/lib/hyroxTests";
import { ATTEMPTS_RULE } from "@/app/lib/challengeAttempts";
import { formatDuration, COMPETITIVE_KIND, TRAINING_KIND, MAX_VIDEO_SECONDS } from "@/app/lib/strengthChallenges";
import { cleanMeetSettings, MEET_TYPE, MEETS_AVAILABLE } from "@/app/lib/liftMeets";

// ---------------------------------------------------------------------------------------------
// Options the builder offers
// ---------------------------------------------------------------------------------------------
export const CUSTOM_TYPES = [
  { id: "goal", label: "Goal total", hint: "Log sessions that add up to a goal (miles, meters, calories or reps)." },
  { id: "max_effort", label: "Max effort in a time limit", hint: "Most in a set time, on video. One result each." },
  { id: "time_trial", label: "Time trial", hint: "Fastest time wins. One result each." },
  { id: "training", label: "Training / personal", hint: "Log progress toward a target. Badge only, no leaderboard." },
  // Olympic Weightlifting online meets (app/lib/liftMeets.js): the settings are kept, but a meet
  // can't be saved until meets are built.
  {
    id: MEET_TYPE,
    label: "Online meet (Olympic Weightlifting)",
    hint: "Divisions by gender, age group and bodyweight class, 3 attempts per lift. Coming later.",
    comingSoon: !MEETS_AVAILABLE,
  },
];

export const CUSTOM_UNITS = [
  { id: "mi", label: "Miles", word: "miles", decimals: 2, maxPerLog: 200 },
  { id: "m", label: "Meters", word: "meters", decimals: 0, maxPerLog: 100_000 },
  { id: "cal", label: "Calories", word: "calories", decimals: 0, maxPerLog: 5_000 },
  { id: "reps", label: "Reps", word: "reps", decimals: 0, maxPerLog: 5_000 },
];
export const unitInfo = (id) => CUSTOM_UNITS.find((u) => u.id === id) || CUSTOM_UNITS[3];

export const PROOF_TYPES = [
  { id: "photo", label: "Photo" },
  { id: "video", label: "Video" },
  { id: "none", label: "None" },
];

export const VISIBILITIES = [
  { id: "draft", label: "Draft (only admins)" },
  { id: "scheduled", label: "Scheduled (goes live at a set time)" },
  { id: "live", label: "Live" },
];

export const MAX_TIERS = 6;
export const MAX_VIDEO_SECONDS_CUSTOM = MAX_VIDEO_SECONDS;
export const CUSTOM_ID_PATTERN = /^cc-[a-z0-9]{6,16}$/;

// Which proof each type allows, and its default.
export function proofOptions(type) {
  if (type === "max_effort") return ["video"];
  if (type === "time_trial") return ["photo", "video", "none"];
  return ["photo", "none"];
}

// A new challenge's starting settings (the builder's blank form).
export function blankDef() {
  return {
    title: "",
    summary: "",
    description: "",
    category: CHALLENGE_CATEGORIES[0]?.name || "Running",
    activity: "",
    type: "goal",
    unit: "mi",
    goal: "",
    tiers: [],
    timeLimitSeconds: 60,
    startsAt: "",
    endsAt: "",
    joinDeadline: "",
    proof: { type: "photo", maxSeconds: 60 },
    points: true,
    placements: true,
    reviewTop3: true,
    disputes: true,
    access: "everyone",
    maxParticipants: "",
    visibility: "draft",
    publishAt: "",
    image: null,
  };
}

// ---------------------------------------------------------------------------------------------
// Checking settings (the builder shows the errors; the server refuses to save with any)
// ---------------------------------------------------------------------------------------------
const str = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const num = (v) => (v === "" || v == null ? null : Number(v));

// Returns { def, errors } with `def` cleaned up and `errors` a list of sentences.
export function normalizeDef(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const errors = [];
  const type = CUSTOM_TYPES.some((t) => t.id === r.type) ? r.type : "goal";
  if (type === MEET_TYPE && !MEETS_AVAILABLE) errors.push("Online meets are coming later. Pick another type for now.");
  const unit = CUSTOM_UNITS.some((u) => u.id === r.unit) ? r.unit : "reps";
  const def = {
    title: str(r.title, 80),
    summary: str(r.summary, 200),
    description: str(r.description, 2000),
    category: str(r.category, 40),
    activity: str(r.activity, 30),
    type,
    unit,
    goal: num(r.goal),
    tiers: [],
    timeLimitSeconds: null,
    startsAt: str(r.startsAt, 16),
    endsAt: str(r.endsAt, 16),
    joinDeadline: str(r.joinDeadline, 16),
    proof: { type: "photo", maxSeconds: null },
    points: type !== "training" && r.points !== false,
    placements: false,
    reviewTop3: false,
    disputes: false,
    access: r.access === "code" ? "code" : "everyone",
    maxParticipants: num(r.maxParticipants),
    visibility: VISIBILITIES.some((v) => v.id === r.visibility) ? r.visibility : "draft",
    publishAt: str(r.publishAt, 16),
    // Online meets (liftMeets.js): lifts, 3 attempts per lift, divisions, minimum per division.
    ...(type === MEET_TYPE ? { meet: cleanMeetSettings(r.meet) } : {}),
    image:
      r.image && typeof r.image === "object" && typeof r.image.url === "string" && /^https:\/\//.test(r.image.url)
        ? {
            url: r.image.url.slice(0, 500),
            originalUrl: typeof r.image.originalUrl === "string" ? r.image.originalUrl.slice(0, 500) : null,
            crop: r.image.crop && typeof r.image.crop === "object" ? r.image.crop : null,
          }
        : null,
  };

  if (def.title.length < 3) errors.push("Give it a name (3 characters or more).");
  if (!def.description) errors.push("Add a description.");
  if (!CHALLENGE_CATEGORIES.some((c) => c.name === def.category)) errors.push("Pick a category.");

  // Goal / tiers.
  const unitMeta = unitInfo(unit);
  if (type === "goal" || type === "training") {
    if (!Number.isFinite(def.goal) || def.goal <= 0) errors.push(`Enter the goal in ${unitMeta.word}.`);
    else def.goal = unitMeta.decimals ? Math.round(def.goal * 100) / 100 : Math.round(def.goal);
  } else if (type === "time_trial") {
    // Optional: the distance or work being timed ("5 miles"), shown as the goal.
    def.goal = Number.isFinite(def.goal) && def.goal > 0 ? def.goal : null;
  } else {
    def.goal = null;
  }
  if (type === "goal") {
    const tiers = Array.isArray(r.tiers) ? r.tiers.map(Number).filter((x) => Number.isFinite(x) && x > 0) : [];
    const all = [...new Set([def.goal, ...tiers].filter((x) => Number.isFinite(x) && x > 0))]
      .map((x) => (unitMeta.decimals ? Math.round(x * 100) / 100 : Math.round(x)))
      .sort((a, b) => a - b);
    if (all.length > MAX_TIERS) errors.push(`At most ${MAX_TIERS} tiers.`);
    def.tiers = all.length > 1 ? all.slice(0, MAX_TIERS) : [];
    if (def.tiers.length) def.goal = def.tiers[0];
  }
  if (type === "max_effort") {
    const s = Math.round(Number(r.timeLimitSeconds));
    // The whole set is filmed in one video, so the limit can't be longer than a video can be.
    if (!Number.isFinite(s) || s < 5 || s > MAX_VIDEO_SECONDS) {
      errors.push(`Set the time limit: 5 to ${MAX_VIDEO_SECONDS} seconds (the whole set has to fit in one video).`);
    }
    def.timeLimitSeconds = Number.isFinite(s) ? s : null;
  }

  // Dates (Central wall clock, "YYYY-MM-DDTHH:MM").
  const start = centralInputToMs(def.startsAt);
  const end = centralInputToMs(def.endsAt);
  if (start == null) errors.push("Set the start date and time.");
  if (end == null) errors.push("Set the end date and time.");
  if (start != null && end != null && end <= start) errors.push("The end has to be after the start.");
  if (def.joinDeadline) {
    const deadline = centralInputToMs(def.joinDeadline);
    if (deadline == null) errors.push("The join deadline isn't a valid date and time.");
    else if (end != null && deadline > end) errors.push("The join deadline has to be before the end.");
  }

  // Proof.
  const allowed = proofOptions(type);
  const proofType = allowed.includes(r.proof?.type) ? r.proof.type : allowed[0];
  def.proof = { type: proofType, maxSeconds: null };
  if (proofType === "video") {
    const s = Math.round(Number(r.proof?.maxSeconds));
    if (!Number.isFinite(s) || s < 5 || s > MAX_VIDEO_SECONDS) errors.push(`Video length: 5 to ${MAX_VIDEO_SECONDS} seconds.`);
    def.proof.maxSeconds = Number.isFinite(s) ? Math.min(MAX_VIDEO_SECONDS, Math.max(5, s)) : 60;
    if (type === "max_effort" && def.timeLimitSeconds && def.proof.maxSeconds < def.timeLimitSeconds) {
      errors.push("The video has to be at least as long as the time limit.");
    }
  }

  // Competitive vs Personal (app/lib/challengeRules.js): with points on, the proof has to be checkable.
  const ruleProblem = customCompetitionProblem({
    pointsEnabled: def.points && type !== "training",
    proofType,
    videoMaxSeconds: proofType === "video" ? Math.max(def.proof.maxSeconds || 0, type === "max_effort" ? def.timeLimitSeconds || 0 : 0) : null,
  });
  if (ruleProblem) errors.push(ruleProblem);
  if (type === "max_effort" && def.points && def.timeLimitSeconds > MAX_EFFORT_SECONDS) {
    errors.push(`Competitive max-effort sets are ${MAX_EFFORT_SECONDS} seconds or less. Shorten it, or turn points off to make it personal.`);
  }

  // Points. Training challenges are badge only.
  const hasBoard = type !== "training";
  def.placements = hasBoard && def.points && r.placements !== false;
  def.reviewTop3 = hasBoard && def.placements && proofType === "video" && r.reviewTop3 !== false;
  def.disputes = hasBoard && r.disputes !== false;

  if (def.maxParticipants != null) {
    if (!Number.isInteger(def.maxParticipants) || def.maxParticipants < 1 || def.maxParticipants > 1_000_000) {
      errors.push("Max participants: a whole number, or leave it blank for no limit.");
    }
  }
  if (def.visibility === "scheduled") {
    const at = centralInputToMs(def.publishAt);
    if (at == null) errors.push("Set when it goes live.");
    else if (end != null && at >= end) errors.push("It has to go live before it ends.");
  } else {
    def.publishAt = "";
  }
  return { def, errors };
}

// When it becomes visible to members (ms): never for drafts.
export function publishAtMs(def) {
  if (def.visibility === "live") return 0;
  if (def.visibility === "scheduled") return centralInputToMs(def.publishAt);
  return null;
}

// ---------------------------------------------------------------------------------------------
// Changes that would break a challenge people already joined
// ---------------------------------------------------------------------------------------------
// Each returns a sentence when it changed. The server refuses them for a challenge with members
// unless the admin confirms (and the builder shows the warning first).
export function breakingChanges(before, after) {
  if (!before) return [];
  const out = [];
  const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  if (before.type !== after.type) out.push("The type changes how results are counted. Results already in won't fit.");
  if (before.unit !== after.unit && before.type !== "time_trial") out.push("The unit changes what every logged number means.");
  if (!same(before.goal, after.goal) && before.type !== "time_trial" && !before.tiers?.length) {
    out.push("The goal changes who has finished (and their pending points).");
  }
  if (!same(before.tiers, after.tiers)) out.push("Changing tiers can remove a tier members are in.");
  if (!same(before.timeLimitSeconds, after.timeLimitSeconds)) out.push("The time limit changes what results mean.");
  if (before.startsAt !== after.startsAt) out.push("The start moves when logging opens.");
  if (before.endsAt !== after.endsAt) out.push("The end moves when it closes and when places are paid.");
  if (before.proof?.type !== after.proof?.type) out.push("The proof rule changes for results already in.");
  if (before.points !== after.points || before.placements !== after.placements) out.push("Points rules change for members already in.");
  if (before.access !== after.access) out.push("Who can join changes.");
  return out;
}

// ---------------------------------------------------------------------------------------------
// Building challenge objects
// ---------------------------------------------------------------------------------------------
const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n) => String(n).padStart(2, "0");
const isoDayOf = (ms) => {
  const { y, m, d } = zonedDate(ms);
  return `${y}-${pad(m)}-${pad(d)}`;
};
const displayDayOf = (ms) => {
  const { y, m, d } = zonedDate(ms);
  return `${SHORT_MONTHS[m - 1]} ${d}, ${y}`;
};
const shortDayOf = (ms) => {
  const { m, d } = zonedDate(ms);
  return `${SHORT_MONTHS[m - 1]} ${d}`;
};
const timeOf = (ms) =>
  new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" });
const atMidnight = (ms) => timeOf(ms) === "12:00 AM";
// "Jan 10" or "Jan 10, 6:00 AM"
const labelOf = (ms) => (atMidnight(ms) ? shortDayOf(ms) : `${shortDayOf(ms)}, ${timeOf(ms)}`);

const n = (x, digits = 0) => Number(x).toLocaleString("en-US", { maximumFractionDigits: digits });
export function formatUnitAmount(unit, x) {
  const u = unitInfo(unit);
  return `${n(x || 0, u.decimals)} ${u.id === "mi" ? "mi" : u.id === "m" ? "m" : u.id === "cal" ? "cal" : "reps"}`;
}

function durationLabel(startMs, endMs) {
  const days = Math.max(1, Math.round((endMs - startMs) / 86_400_000));
  if (days <= 1) return "1 Day";
  if (days < 14) return `${days} Days`;
  if (days <= 31) return days <= 17 ? "2 Weeks" : "1 Month";
  return `${Math.round(days / 7)} Weeks`;
}

// Tier ids: "<id>" for a single goal, "<id>-<amount>" per tier (decimals as "p": 3.5 -> 3p5).
export const tierId = (baseId, amount) => `${baseId}-${String(amount).replace(".", "p")}`;

// A score as members read it: "12:34" for times, "45 reps", "3.2 mi".
export function formatChallengeScore(challenge, score) {
  if (score == null) return "";
  if (challenge?.scoreFormat === "time") return formatDuration(score);
  if (challenge?.scoreFormat === "time-tenths") return formatTenths(score);
  if (challenge?.scoreFormat === "meters") return `${Number(score).toLocaleString("en-US")} m`;
  if (challenge?.custom && challenge.unit && unitInfo(challenge.unit)) return formatUnitAmount(challenge.unit, score);
  return `${Number(score).toLocaleString()} ${challenge?.unit || ""}`.trim();
}

// "12:34", "1:02:03", "754" -> seconds, or null.
export function parseTime(text) {
  const t = String(text || "").trim();
  if (/^\d+(\.\d+)?$/.test(t)) return Number(t);
  const m = t.match(/^(?:(\d+):)?(\d{1,2}):(\d{2}(?:\.\d+)?)$/);
  if (!m) return null;
  const [, h, mi, s] = m;
  const secs = Number(s);
  if (secs >= 60 || Number(mi) >= 60 && h) return null;
  return (Number(h) || 0) * 3600 + Number(mi) * 60 + secs;
}

// Turns one stored row into its challenge object(s). `row`: { id, def, paused, ended_early_at,
// visibility, publish_at }.
export function buildCustomChallenges(row) {
  const def = row?.def;
  if (!row || !CUSTOM_ID_PATTERN.test(row.id) || !def || typeof def !== "object") return [];
  // Online meets aren't built yet (liftMeets.js): never shown to members.
  if (def.type === MEET_TYPE && !MEETS_AVAILABLE) return [];
  const startsAt = centralInputToMs(def.startsAt);
  const plannedEnd = centralInputToMs(def.endsAt);
  if (startsAt == null || plannedEnd == null || plannedEnd <= startsAt) return [];
  const endedEarlyAt = row.ended_early_at ? Date.parse(row.ended_early_at) : null;
  const endsAt = Number.isFinite(endedEarlyAt) && endedEarlyAt < plannedEnd ? Math.max(startsAt, endedEarlyAt) : plannedEnd;
  const joinClosesAt = Math.min(def.joinDeadline ? centralInputToMs(def.joinDeadline) ?? startsAt : startsAt, endsAt);
  const unit = unitInfo(def.unit);
  const type = def.type;
  const proofType = def.proof?.type || "photo";
  const activity = def.activity || (type === "goal" ? unit.label : "");

  const common = {
    custom: true,
    customId: row.id,
    customType: type,
    title: def.title,
    summary: def.summary || def.description.split(/(?<=[.!?])\s/)[0].slice(0, 200),
    description: def.description,
    category: def.category,
    imageUrl: def.image?.url || null,
    startsAt,
    endsAt,
    plannedEndsAt: plannedEnd,
    endedEarly: endsAt < plannedEnd,
    startDay: isoDayOf(startsAt),
    endDay: isoDayOf(endsAt - 1),
    startDate: displayDayOf(startsAt),
    endDate: displayDayOf(endsAt - 1),
    postedDate: displayDayOf(startsAt),
    startLabel: labelOf(startsAt),
    endLabel: labelOf(endsAt),
    dateRange: `${shortDayOf(startsAt)} – ${shortDayOf(endsAt - 1)}`,
    duration: durationLabel(startsAt, endsAt),
    joinOpensAt: 0,
    joinClosesAt,
    paused: Boolean(row.paused),
    hidden: Boolean(row.hidden),
    visibility: row.visibility || def.visibility,
    publishAt: row.publish_at ? Date.parse(row.publish_at) : publishAtMs(def),
    proofType,
    videoMaxSeconds: proofType === "video" ? def.proof?.maxSeconds || 60 : null,
    pointsEnabled: Boolean(def.points),
    placementsEnabled: Boolean(def.placements),
    reviewTop3: Boolean(def.reviewTop3),
    disputesEnabled: Boolean(def.disputes),
    joinRequiresCode: def.access === "code",
    maxParticipants: Number.isInteger(def.maxParticipants) ? def.maxParticipants : null,
    participants: 0,
    progress: 0,
    joined: false,
    leaderboard: [],
    accent: type === "training" ? "from-slate-600 to-slate-800" : "from-rival-red to-rival-red-dim",
    prize: !def.points ? "Completion badge" : def.placements ? "Points + places" : "Points",
    badgeDetail: `${def.category} · ${displayDayOf(startsAt)} – ${displayDayOf(endsAt - 1)}`,
  };

  if (type === "goal") {
    const amounts = def.tiers?.length ? def.tiers : [def.goal];
    const sportKey = `cc:${row.id}`;
    const tierIds = amounts.length > 1 ? amounts.map((a) => tierId(row.id, a)) : [row.id];
    const words = goalWordsFor(def, unit, activity, proofType);
    const sport = {
      category: def.category,
      name: activity,
      unit: unit.id,
      weekly: [],
      monthly: [],
      reviewOver: unit.maxPerLog,
      maxPerLog: unit.maxPerLog,
      custom: true,
      words,
    };
    const challenges = amounts.map((amount, i) => ({
      ...common,
      id: tierIds[i],
      kind: "running-goal",
      sport: sportKey,
      period: "custom",
      goalAmount: amount,
      tierIds,
      tierLabel: amounts.length > 1 ? formatUnitAmount(unit.id, amount) : null,
      title: amounts.length > 1 ? `${def.title} · ${formatUnitAmount(unit.id, amount)}` : def.title,
      goal: formatUnitAmount(unit.id, amount),
      unit: unit.id,
      badgeTitle: `${def.title}${amounts.length > 1 ? ` · ${formatUnitAmount(unit.id, amount)}` : ""}`,
      prize: def.points ? common.prize : "Completion badge",
    }));
    return { challenges, sports: [[sportKey, sport]] };
  }

  if (type === "training") {
    return {
      challenges: [
        {
          ...common,
          id: row.id,
          kind: TRAINING_KIND,
          type: "training",
          log: "amount",
          logUnit: unit.word,
          logDecimals: unit.decimals,
          maxLogValue: unit.maxPerLog,
          target: { kind: "total", total: def.goal },
          goal: formatUnitAmount(unit.id, def.goal),
          unit: unit.id,
          badgeTitle: `${def.title} — Completed`,
        },
      ],
      sports: [],
    };
  }

  if (type === "max_effort") {
    const secs = def.timeLimitSeconds;
    const limit = secs % 60 === 0 ? `${secs / 60} minute${secs === 60 ? "" : "s"}` : `${secs} seconds`;
    return {
      challenges: [
        {
          ...common,
          id: row.id,
          kind: COMPETITIVE_KIND,
          type: "competitive",
          seconds: secs,
          goal: `Most ${unit.word} in ${limit}`,
          unit: unit.id,
          scoreDecimals: unit.decimals,
          maxScore: unit.maxPerLog,
          badgeTitle: def.title,
        },
      ],
      sports: [],
    };
  }

  // time_trial
  const video = proofType === "video";
  return {
    challenges: [
      {
        ...common,
        id: row.id,
        kind: video ? COMPETITIVE_KIND : "custom-result",
        type: "time-trial",
        lowerIsBetter: true,
        scoreFormat: "time",
        unit: "time",
        seconds: null,
        goal: def.goal ? `Fastest ${formatUnitAmount(unit.id, def.goal)}` : "Fastest time",
        maxScore: 24 * 3600,
        badgeTitle: def.title,
      },
    ],
    sports: [],
  };
}

function goalWordsFor(def, unit, activity, proofType) {
  const amountWord = unit.word;
  const proof =
    proofType === "none"
      ? "No proof needed for this challenge."
      : `A photo or screenshot showing this session's ${amountWord}.`;
  return {
    noun: "session",
    Noun: "Session",
    logLabel: "Log a Session",
    amountWord,
    amountLabel: `${amountWord[0].toUpperCase()}${amountWord.slice(1)} for this session`,
    placeholder: unit.id === "mi" ? "e.g. 5.2" : unit.id === "m" ? "e.g. 5000" : "e.g. 50",
    proof,
    howTo: [
      proofType === "none"
        ? `After each session, note the ${amountWord}.`
        : `After each session, take a photo or screenshot showing the ${amountWord}.`,
      `Tap Log a Session, enter the ${amountWord} and the day${proofType === "none" ? "" : ", and attach the photo"}. Two sessions in a day? Log each one on its own.`,
      `Your sessions add up toward the goal${activity ? ` (${activity})` : ""}.`,
    ],
  };
}

// ---------------------------------------------------------------------------------------------
// Loading into the registry (server and app)
// ---------------------------------------------------------------------------------------------
// rows: custom_challenges rows; controls: challenge_controls rows ({ challenge_id, paused,
// ended_early_at }). Replaces everything the registry held.
export function setChallengeData({ rows = [], controls = [] } = {}) {
  const challenges = new Map();
  const sports = new Map();
  for (const row of rows) {
    const built = buildCustomChallenges(row);
    if (!built || Array.isArray(built)) continue;
    for (const c of built.challenges) challenges.set(c.id, c);
    for (const [key, sport] of built.sports) sports.set(key, sport);
  }
  const controlMap = new Map();
  for (const c of controls) {
    if (!c?.challenge_id) continue;
    const endedEarlyAt = c.ended_early_at ? Date.parse(c.ended_early_at) : null;
    controlMap.set(c.challenge_id, {
      paused: Boolean(c.paused),
      hidden: Boolean(c.hidden),
      endedEarlyAt: Number.isFinite(endedEarlyAt) ? endedEarlyAt : null,
    });
  }
  replaceRegistry({ challenges, sports, controls: controlMap });
}

// Can members join right now (before its join deadline, not paused or hidden)? The server decides
// for sure (it also checks codes and the participant limit).
export const isCustomJoinable = (challenge, now = Date.now()) =>
  !challenge.paused && !challenge.hidden && now < challenge.joinClosesAt && now < challenge.endsAt;

// Is this challenge visible to members right now (published, not a draft)? Hidden/paused ones stay
// visible to members already in them.
export function isPublished(challenge, now = Date.now()) {
  if (!challenge?.custom) return true;
  if (challenge.visibility === "draft") return false;
  return Number.isFinite(challenge.publishAt) ? now >= challenge.publishAt : challenge.visibility === "live";
}

export { withControls };

// ---------------------------------------------------------------------------------------------
// Words members read on a custom challenge (ChallengeDetail.js, TrainingChallengeDetail.js)
// ---------------------------------------------------------------------------------------------
const timeLimitWords = (secs) =>
  !secs ? "" : secs % 60 === 0 ? `${secs / 60}-minute` : `${secs}-second`;

// "How to Submit" steps for max-effort and time-trial challenges (goal ones use their sport words).
export function customHowTo(challenge) {
  const video = challenge.proofType === "video";
  const none = challenge.proofType === "none";
  const unit = unitInfo(challenge.unit === "time" ? "reps" : challenge.unit);
  if (challenge.customType === "max_effort") {
    return [
      "Set up your phone so your whole body and the timer are in frame.",
      `Start the ${timeLimitWords(challenge.seconds)} timer and get as many ${unit.word} as you can.`,
      `Tap Submit Results, enter your count and attach the video (up to ${challenge.videoMaxSeconds} seconds).`,
    ];
  }
  if (challenge.customType === "time_trial") {
    return [
      video
        ? `Film the whole effort (up to ${challenge.videoMaxSeconds} seconds of video), with the clock in frame if you can.`
        : none
          ? "Time your effort from start to finish."
          : "Time your effort, then take a photo or screenshot that shows your time.",
      `Tap Submit Results and enter your time as h:mm:ss or mm:ss${video ? ", and attach the video" : none ? "" : ", and attach the photo"}.`,
      video ? "Only your best attempt counts. Fastest time wins." : "A new submission replaces your previous one. Fastest time wins.",
    ];
  }
  return [
    none ? "Note your result when you finish." : "Take a photo or screenshot that clearly shows your result.",
    `Tap Submit Results and enter it${none ? "" : " with the photo"}.`,
  ];
}

// "Rules" for any custom challenge.
export function customRules(challenge) {
  const rules = [];
  const at = (ms) => `${shortDayOf(ms)}, ${timeOf(ms)}`;
  const start = at(challenge.startsAt);
  const end = at(challenge.endsAt);
  rules.push(`Runs from ${start} to ${end} Central, the same for everyone.`);
  const joinBy = Number.isFinite(challenge.joinClosesAt) ? at(challenge.joinClosesAt) : null;
  rules.push(
    joinBy && challenge.joinClosesAt !== challenge.startsAt
      ? `Join by ${joinBy} Central.`
      : "Join any time before it starts. Joining closes when it starts.",
  );
  if (challenge.joinRequiresCode) rules.push("You need a join code to take part.");
  if (challenge.maxParticipants) rules.push(`Open to the first ${challenge.maxParticipants.toLocaleString("en-US")} members who join.`);
  if (challenge.kind === "running-goal") {
    const u = unitInfo(challenge.unit);
    rules.push(`Every session you log adds to your total. Ranked by total ${u.word}.`);
    if (challenge.tierIds?.length > 1) rules.push("You can be in one goal level at a time. Switch any time before it starts.");
  } else if (challenge.lowerIsBetter) {
    rules.push(`Ranked by time, fastest first. ${challenge.kind === COMPETITIVE_KIND ? ATTEMPTS_RULE : "A new submission replaces your previous one."}`);
  } else if (challenge.kind !== TRAINING_KIND) {
    rules.push(`Ranked by ${unitInfo(challenge.unit).word}, most first. ${challenge.kind === COMPETITIVE_KIND ? ATTEMPTS_RULE : "A new submission replaces your previous one."}`);
  }
  if (challenge.proofType === "none") rules.push("No proof needed. Any member can still flag a result that looks wrong.");
  else rules.push(`Every result needs ${challenge.proofType === "video" ? "a video" : "photo proof"}, and any member can flag one that looks wrong.`);
  if (challenge.reviewTop3 && challenge.placementsEnabled) rules.push("The top 3 results are reviewed before placement points are paid.");
  if (challenge.pointsEnabled) rules.push("Invalid results are removed and lose all points from this challenge, plus 1.");
  else rules.push("Invalid results are removed.");
  return rules;
}


// The join screen's short rules (JoinWelcomeSheet.js).
export function customJoinRules(challenge) {
  const none = challenge.proofType === "none";
  const video = challenge.proofType === "video";
  const points = challenge.pointsEnabled;
  const rules = [];
  if (challenge.kind === "running-goal") {
    const word = unitInfo(challenge.unit).word;
    rules.push(`Log each session with its ${word}${none ? "" : " and a photo that shows it"}. Two-a-days count.`);
    rules.push(`Goal: reach ${challenge.goal} by ${challenge.endDate}.${points ? " That's finishing, and it earns points." : ""}`);
    if (challenge.tierIds?.length > 1) rules.push("One goal level at a time. You can switch until it starts.");
  } else if (challenge.kind === TRAINING_KIND) {
    rules.push(`Log your ${challenge.logUnit}${none ? "" : " with a photo"} each time.`);
    rules.push(`Goal: ${challenge.goal}.`);
    rules.push("Personal challenge: earn a badge, no points.");
    return rules;
  } else {
    rules.push(
      `Submit your ${challenge.lowerIsBetter ? "time" : "result"}${video ? " with a video" : none ? "" : " with a photo that shows it"}.${video ? "" : ` You can replace it until ${challenge.endDate}.`}`,
    );
    rules.push(`Goal: ${challenge.goal}.${points ? " Submitting is finishing, and it earns points." : ""}`);
  }
  if (points && challenge.placementsEnabled) {
    rules.push(`Top 3 earn bonus points when it ends${challenge.reviewTop3 ? ", once an admin approves their video" : ""}.`);
  }
  if (!points) rules.push("For the badge: no points on this one.");
  return rules;
}
