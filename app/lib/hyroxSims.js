// HYROX simulations: personal, badge only. No "use client": the server and the app share it.
//
//   HYROX Full Sim    8 × (1 km run + a station), the race format
//   HYROX Short Sim   the admin's format (by default the same stations at about half distance)
//
// Members log their total time, and optionally a split for each run and station, with their
// division (Open or Pro), which sets the weights they see. Their best time and history show on the
// sim's page; the first finish of each sim earns its badge. Shown in the HYROX category (behind its
// launch switch).
//
// The admin edits each sim (name, runs, stations and their distances, the weights per division)
// in Admin > HYROX Sims; saved in challenge_templates "hyrox_sims" (migration 20270111000000_…).
// No weights are written here: they're entered in admin, like the Wall Ball weights.
import { cleanYouTubeUrl } from "@/app/lib/guideVideos";

export const SIMS_KEY = "hyrox_sims";
export const SIMS_CATEGORY = "HYROX";
export const SIM_KEYS = ["full", "short"];
export const DIVISIONS = [
  { key: "open", label: "Open" },
  { key: "pro", label: "Pro" },
];
export const SIM_LIMITS = { runs: 12, stations: 12, logs: 200 };
export const SIM_TIME_LIMITS = { min: 60, max: 6 * 3600 };

const station = (key, name, full, half) => ({ key, name, full, half });
const STATIONS = [
  station("skierg", "SkiErg", "1,000 m", "500 m"),
  station("sled-push", "Sled Push", "50 m", "25 m"),
  station("sled-pull", "Sled Pull", "50 m", "25 m"),
  station("burpee-broad-jumps", "Burpee Broad Jumps", "80 m", "40 m"),
  station("row", "Rowing", "1,000 m", "500 m"),
  station("farmers-carry", "Farmers Carry", "200 m", "100 m"),
  station("sandbag-lunges", "Sandbag Lunges", "100 m", "50 m"),
  station("wall-balls", "Wall Balls", "100 reps", "50 reps"),
];

const DEFAULT_SIMS = {
  full: {
    name: "HYROX Full Sim",
    description: "The full race format: 8 × 1 km run, each followed by a station. Log your total time, and your splits if you have them.",
    runs: 8,
    runLabel: "1 km",
    stations: STATIONS.map((s) => ({ key: s.key, name: s.name, amount: s.full })),
  },
  short: {
    name: "HYROX Short Sim",
    description: "A shorter simulation: 8 × 500 m run, each followed by a station at about half distance.",
    runs: 8,
    runLabel: "500 m",
    stations: STATIONS.map((s) => ({ key: s.key, name: s.name, amount: s.half })),
  },
};

const text = (v, max) => (typeof v === "string" ? v.replace(/\r\n/g, "\n").trim().slice(0, max) : "");
const slugOf = (s) =>
  String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);

// Weights per division and sex, as the admin types them ("e.g. 102 kg incl. sled").
function cleanWeights(raw) {
  const out = {};
  for (const d of DIVISIONS) out[d.key] = { men: text(raw?.[d.key]?.men, 40), women: text(raw?.[d.key]?.women, 40) };
  return out;
}

function cleanSim(key, raw) {
  const d = DEFAULT_SIMS[key];
  const r = raw && typeof raw === "object" ? raw : {};
  const stations = [];
  for (const [i, s] of (Array.isArray(r.stations) ? r.stations : d.stations).slice(0, SIM_LIMITS.stations).entries()) {
    const name = text(s?.name, 40);
    if (!name) continue;
    let k = slugOf(s?.key || name) || `station-${i + 1}`;
    while (stations.some((x) => x.key === k)) k = `${k}-${i + 1}`;
    stations.push({ key: k, name, amount: text(s?.amount, 40), weights: cleanWeights(s?.weights) });
  }
  const runs = Math.round(Number(r.runs ?? d.runs));
  return {
    key,
    name: text(r.name, 60) || d.name,
    description: text(r.description, 500) || (r.name ? "" : d.description),
    runs: Number.isFinite(runs) && runs >= 0 && runs <= SIM_LIMITS.runs ? runs : d.runs,
    runLabel: text(r.runLabel, 30) || (r.runLabel === "" ? "" : d.runLabel),
    stations,
    guideVideoUrl: cleanYouTubeUrl(r.guideVideoUrl),
    hidden: Boolean(r.hidden),
  };
}

export function cleanSimsConfig(raw) {
  const sims = raw && typeof raw === "object" && raw.sims && typeof raw.sims === "object" ? raw.sims : {};
  return { sims: Object.fromEntries(SIM_KEYS.map((k) => [k, cleanSim(k, sims[k])])) };
}

const config = cleanSimsConfig({});
export function applySimsConfig(raw) {
  Object.assign(config, cleanSimsConfig(raw && Object.keys(raw).length ? raw : {}));
}
export const simsConfig = () => config;
export const getSim = (key, cfg = config) => (SIM_KEYS.includes(key) ? cfg.sims[key] : null);

// The order of a sim: run 1, station 1, run 2, station 2, ... (runs and stations interleaved).
export function segmentsFor(sim) {
  const out = [];
  const rounds = Math.max(sim.runs, sim.stations.length);
  for (let i = 0; i < rounds; i++) {
    if (i < sim.runs) out.push({ key: `run-${i + 1}`, kind: "run", label: `Run ${i + 1}${sim.runLabel ? ` · ${sim.runLabel}` : ""}` });
    const s = sim.stations[i];
    if (s) out.push({ key: `station-${s.key}`, kind: "station", label: `${s.name}${s.amount ? ` · ${s.amount}` : ""}`, station: s });
  }
  return out;
}

export const weightFor = (station, division, sex) => {
  const w = station.weights?.[division] || {};
  if (sex === "male") return w.men || "";
  if (sex === "female") return w.women || "";
  return [w.men && `Men ${w.men}`, w.women && `Women ${w.women}`].filter(Boolean).join(" · ");
};

export const simBadgeTitle = (sim) => `${sim.name} — Completed`;
export const divisionLabel = (key) => DIVISIONS.find((d) => d.key === key)?.label || "";

// Best (lowest) total of a sim's logs, optionally in one division.
export function bestSim(logs, simKey, division) {
  const mine = (logs || []).filter((l) => l.sim === simKey && (!division || l.division === division));
  return mine.reduce((b, l) => (b == null || l.total < b.total ? l : b), null);
}

export const formatSimTime = (seconds) => {
  if (seconds == null || !Number.isFinite(seconds)) return "—";
  const s = Math.round(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
};

// "1:05:30", "65:30" or "65" (minutes) -> seconds, or null.
export function parseSimTime(input) {
  const t = String(input || "").trim();
  if (!t) return null;
  if (/^\d+$/.test(t)) return Number(t) * 60;
  const parts = t.split(":");
  if (parts.length < 2 || parts.length > 3 || parts.some((p) => !/^\d+(\.\d+)?$/.test(p))) return null;
  const nums = parts.map(Number);
  const [h, m, s] = nums.length === 3 ? nums : [0, ...nums];
  if (m >= 60 && nums.length === 3) return null;
  if (s >= 60) return null;
  return Math.round(h * 3600 + m * 60 + s);
}
