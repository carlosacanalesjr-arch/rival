import {
  FOCUS_SEPARATOR,
  categoriesWithLevelSelector,
  getLevelOrder,
  levelKeyFor,
  parentLevelKey,
  parseLevelKey,
  programs as builtInPrograms,
} from "@/app/lib/programsData";

// Program workouts uploaded as a CSV file (Admin > Upload), shared by the server (reading the
// file, working out what would change) and the app (showing uploaded workouts to members).
//
// File layout: a header row, then one row per exercise; any number of programs in one file. The
// template is public/templates/program-workouts-template.csv (downloadable from Admin > Upload).
//
// What an upload stores: one entry per program, or per program and level for programs with level-
// specific workouts, or per program, level and agency focus (level key "Beginner~Police", see
// levelKeyFor in programsData.js). Admin > Programs (the day editor) saves to the same place. Each holds the program's weeks: { week, title, focus?, phase?, days: [{ day,
// label?, equipment?, warmup, exercises, cooldown }] }, the same shape as the built-in programs in
// programsData.js, plus videoUrl/imageUrl on exercises. Members' enrollment and progress are saved
// separately (program_enrollments, keyed by program id, week and day number), and an upload never
// touches them.

export const FLAT_LEVEL = "flat";
export const SECTIONS = ["warmup", "exercises", "cooldown"];
const SECTION_TITLES = { warmup: "Warm-Up", exercises: "Exercises", cooldown: "Cooldown" };

// Columns, in template order. `aliases` are other headings accepted for the same column
// (compared lower case, letters and digits only).
export const UPLOAD_COLUMNS = [
  { key: "program", heading: "program", required: true, aliases: ["programid", "programname"] },
  { key: "level", heading: "level", aliases: [] },
  // Optional: Law Enforcement Prep workouts for one agency focus (Police, DPS Trooper, Border
  // Patrol). Needs a level. Blank = the level's workouts, which every focus uses unless it has its own.
  { key: "agencyFocus", heading: "agency_focus", aliases: ["agency", "agencyfocus"] },
  { key: "phase", heading: "month/phase", aliases: ["month", "phase", "monthphase"] },
  { key: "week", heading: "week", required: true, aliases: [] },
  { key: "day", heading: "day", required: true, aliases: [] },
  { key: "order", heading: "order", aliases: ["position", "sort"] },
  { key: "exercise", heading: "exercise", required: true, aliases: ["exercisename", "name"] },
  { key: "sets", heading: "sets", aliases: [] },
  { key: "reps", heading: "reps", aliases: [] },
  { key: "duration", heading: "time/distance", aliases: ["timedistance", "time", "distance", "duration"] },
  { key: "rest", heading: "rest", aliases: [] },
  { key: "notes", heading: "notes", aliases: [] },
  { key: "videoUrl", heading: "video_url", aliases: ["videourl", "video"] },
  { key: "imageUrl", heading: "image_url", aliases: ["imageurl", "image"] },
  { key: "focus", heading: "todays_focus", aliases: ["todaysfocus", "focus", "dayfocus"] },
  { key: "equipment", heading: "equipment", aliases: [] },
  // Optional extras, not in the template by default.
  { key: "section", heading: "section", aliases: ["part", "block"] },
  { key: "intensity", heading: "intensity", aliases: ["effort", "pace"] },
];

const norm = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();

const HEADER_LOOKUP = new Map();
for (const col of UPLOAD_COLUMNS) {
  HEADER_LOOKUP.set(norm(col.heading), col.key);
  for (const alias of col.aliases) HEADER_LOOKUP.set(alias, col.key);
}

// Programs an upload can fill: everything but Pilates, which has its own editor.
export function uploadablePrograms(list = builtInPrograms) {
  return list.filter((p) => p.kind !== "pilates");
}

function findProgram(value, list) {
  const n = norm(value);
  if (!n) return null;
  return list.find((p) => norm(p.id) === n) || list.find((p) => norm(p.title) === n) || null;
}

// "flat" when every level shares the same workouts; otherwise the levels a member can pick.
function levelMode(program) {
  if (program.levels) return "leveled";
  if (categoriesWithLevelSelector.includes(program.category)) return "optional";
  return "fixed"; // one level per program record (e.g. HYROX Beginner)
}

function parseWholeNumber(raw, min, max) {
  const text = clean(raw);
  if (!/^\d+$/.test(text)) return null;
  const n = Number(text);
  return n >= min && n <= max ? n : null;
}

function parseOrder(raw) {
  const text = clean(raw);
  if (!/^\d+(\.\d+)?$/.test(text)) return null;
  return Number(text);
}

function parseSection(raw) {
  const n = norm(raw);
  if (!n || ["main", "exercises", "exercise", "workout", "work", "mainset"].includes(n)) return "exercises";
  if (["warmup", "wu", "warm"].includes(n)) return "warmup";
  if (["cooldown", "cd", "cool"].includes(n)) return "cooldown";
  return null;
}

function isWebLink(text) {
  try {
    const url = new URL(text);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

function splitEquipment(raw) {
  return clean(raw)
    .split(/[,;\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

// The built-in weeks for a program and level (week titles come from here).
function builtInWeeks(program, levelKey) {
  const { level } = parseLevelKey(levelKey);
  if (level && program.levels) return program.levels[level]?.weeks || [];
  return program.weeks || program.levels?.[Object.keys(program.levels)[0]]?.weeks || [];
}

// Reads groups of rows, one group per program (see parseProgramCsv). `tabs` is [{ title, rows }]
// with rows as arrays of cell text, the header row first; a row's number is its index + 1, so blank
// placeholder rows keep the file's own row numbers. Returns:
//   entries   Map "<programId>|<levelKey>" -> { programId, levelKey, tab, content: { weeks } }
//             (only from programs without errors)
//   errors    [{ tab, row, message }]   a program with any error isn't uploaded
//   warnings  [{ tab, row, message }]   uploaded anyway
//   tabs      [{ title, status: "ok" | "errors" | "skipped", programId?, programTitle?, rows, note? }]
function parseGroups(tabs, programList = builtInPrograms) {
  const list = uploadablePrograms(programList);
  const errors = [];
  const warnings = [];
  const tabSummaries = [];
  const entries = new Map();
  const programTab = new Map(); // programId -> first tab that used it

  for (const { title, rows } of tabs) {
    const tabErrors = [];
    const err = (row, message) => tabErrors.push({ tab: title, row, message });
    const warn = (row, message) => warnings.push({ tab: title, row, message });

    // Header row: the first row with anything in it.
    const headerIndex = rows.findIndex((r) => r.some((c) => clean(c)));
    if (headerIndex === -1) {
      tabSummaries.push({ title, status: "skipped", rows: 0, note: "Empty tab" });
      continue;
    }
    const header = rows[headerIndex];
    const colIndex = {};
    const unknown = [];
    header.forEach((cell, i) => {
      const key = HEADER_LOOKUP.get(norm(cell));
      if (key && colIndex[key] === undefined) colIndex[key] = i;
      else if (clean(cell) && !key) unknown.push(clean(cell));
    });
    const missing = UPLOAD_COLUMNS.filter((c) => c.required && colIndex[c.key] === undefined).map((c) => c.heading);
    if (missing.length === UPLOAD_COLUMNS.filter((c) => c.required).length) {
      // Doesn't look like a program tab at all (notes, instructions…): leave it out quietly.
      tabSummaries.push({ title, status: "skipped", rows: 0, note: "No program/week/day/exercise columns, so not a program tab" });
      continue;
    }
    if (missing.length) {
      err(headerIndex + 1, `Missing column${missing.length > 1 ? "s" : ""}: ${missing.join(", ")}`);
      errors.push(...tabErrors);
      tabSummaries.push({ title, status: "errors", rows: 0 });
      continue;
    }
    if (unknown.length) warn(headerIndex + 1, `Column${unknown.length > 1 ? "s" : ""} not used: ${unknown.join(", ")}`);

    const cell = (r, key) => (colIndex[key] === undefined ? "" : clean(r[colIndex[key]]));

    let program = null;
    const parsedRows = [];
    for (let i = headerIndex + 1; i < rows.length; i++) {
      const r = rows[i];
      const rowNumber = i + 1; // as a spreadsheet app numbers it
      if (!r || !r.some((c) => clean(c))) continue;

      const rowProgram = cell(r, "program");
      const exercise = cell(r, "exercise");
      if (!rowProgram) {
        err(rowNumber, "Program is blank");
        continue;
      }
      const match = findProgram(rowProgram, programList);
      if (!match) {
        err(rowNumber, `Unknown program "${rowProgram}". Use a program name or id from Admin > Programs.`);
        continue;
      }
      if (match.kind === "pilates") {
        err(rowNumber, "Pilates classes are edited in Admin > Pilates, not from the upload");
        continue;
      }
      if (!program) program = match;
      else if (program.id !== match.id) {
        err(rowNumber, `Expected ${program.title} here, not "${rowProgram}"`);
        continue;
      }

      const rowErrors = [];
      const week = parseWholeNumber(cell(r, "week"), 1, 52);
      if (!cell(r, "week")) rowErrors.push("Week is blank");
      else if (week === null) rowErrors.push(`Week "${cell(r, "week")}" isn't a whole number from 1 to 52`);
      const day = parseWholeNumber(cell(r, "day"), 1, 7);
      if (!cell(r, "day")) rowErrors.push("Day is blank");
      else if (day === null) rowErrors.push(`Day "${cell(r, "day")}" isn't a whole number from 1 to 7`);
      if (!exercise) rowErrors.push("Exercise is blank");

      let order = null;
      if (cell(r, "order")) {
        order = parseOrder(cell(r, "order"));
        if (order === null) rowErrors.push(`Order "${cell(r, "order")}" isn't a number`);
      }
      let sets = null;
      if (cell(r, "sets")) {
        sets = parseWholeNumber(cell(r, "sets"), 1, 99);
        if (sets === null) rowErrors.push(`Sets "${cell(r, "sets")}" isn't a whole number from 1 to 99`);
      }
      const section = parseSection(cell(r, "section"));
      if (!section) rowErrors.push(`Section "${cell(r, "section")}" should be warm-up, main or cooldown`);
      for (const key of ["videoUrl", "imageUrl"]) {
        const v = cell(r, key);
        if (v && !isWebLink(v)) rowErrors.push(`${key === "videoUrl" ? "video_url" : "image_url"} "${v}" isn't a web link (https://…)`);
      }

      // Level.
      const rawLevel = cell(r, "level");
      const mode = levelMode(match);
      const order_ = getLevelOrder(match.category);
      let levelKey = FLAT_LEVEL;
      if (rawLevel) {
        const canonical = order_.find((l) => norm(l) === norm(rawLevel));
        if (mode === "fixed") {
          if (norm(rawLevel) !== norm(match.difficulty)) {
            rowErrors.push(
              `${match.title} is ${match.difficulty || "a single level"} only, so the level can't be "${rawLevel}". Leave it blank or put it in that level's own program.`
            );
          }
        } else if (!canonical) {
          rowErrors.push(`Unknown level "${rawLevel}" for ${match.title}. Use ${order_.join(", ")}.`);
        } else {
          levelKey = canonical;
        }
      } else if (mode === "leveled") {
        rowErrors.push(`Level is blank. ${match.title} has different workouts per level: ${order_.join(", ")}.`);
      }

      // Agency focus (Law Enforcement Prep).
      const rawFocus = cell(r, "agencyFocus");
      if (rawFocus) {
        const focus = (match.focusOptions || []).find((f) => norm(f) === norm(rawFocus));
        if (!match.focusOptions) rowErrors.push(`${match.title} has no agency focus. Leave agency_focus blank.`);
        else if (!focus) rowErrors.push(`Unknown agency focus "${rawFocus}" for ${match.title}. Use ${match.focusOptions.join(", ")}.`);
        else if (levelKey === FLAT_LEVEL) rowErrors.push(`Agency focus needs a level too (${order_.join(", ")}).`);
        else levelKey = levelKeyFor(levelKey, focus);
      }

      if (rowErrors.length) {
        rowErrors.forEach((m) => err(rowNumber, m));
        continue;
      }
      parsedRows.push({
        rowNumber,
        levelKey,
        week,
        day,
        order,
        section,
        phase: cell(r, "phase"),
        focus: cell(r, "focus"),
        equipment: cell(r, "equipment"),
        item: {
          name: exercise,
          ...(sets ? { sets } : {}),
          ...(cell(r, "reps") ? { reps: cell(r, "reps") } : {}),
          ...(cell(r, "duration") ? { duration: cell(r, "duration") } : {}),
          ...(cell(r, "intensity") ? { intensity: cell(r, "intensity") } : {}),
          ...(cell(r, "rest") ? { rest: cell(r, "rest") } : {}),
          ...(cell(r, "notes") ? { notes: cell(r, "notes") } : {}),
          ...(cell(r, "videoUrl") ? { videoUrl: cell(r, "videoUrl") } : {}),
          ...(cell(r, "imageUrl") ? { imageUrl: cell(r, "imageUrl") } : {}),
        },
      });
    }

    if (program && programTab.has(program.id)) {
      err(headerIndex + 1, `${program.title} appears twice in the file`);
    } else if (program) {
      programTab.set(program.id, title);
    }

    // A program with a level selector can mix rows for the shared workouts (blank level) and rows
    // for one level, like Admin > Programs. Point it out in case a level was left blank by mistake.
    if (program && levelMode(program) === "optional") {
      const withLevel = parsedRows.filter((p) => p.levelKey !== FLAT_LEVEL);
      const blank = parsedRows.filter((p) => p.levelKey === FLAT_LEVEL);
      if (withLevel.length && blank.length) {
        warn(
          blank[0].rowNumber,
          `${blank.length} row${blank.length === 1 ? " has" : "s have"} no level (from row ${blank[0].rowNumber}): ${
            blank.length === 1 ? "it updates" : "they update"
          } the workouts shared by levels without their own, not one level. Fill in the level if ${
            blank.length === 1 ? "it was" : "they were"
          } meant for one.`
        );
      }
    }

    // Exercise order within a day: no two rows with the same order number in the same section.
    const seenOrder = new Map();
    for (const p of parsedRows) {
      if (p.order === null) continue;
      const k = `${p.levelKey}|${p.week}|${p.day}|${p.section}|${p.order}`;
      if (seenOrder.has(k)) err(p.rowNumber, `Order ${p.order} is already used on row ${seenOrder.get(k)} for the same day`);
      else seenOrder.set(k, p.rowNumber);
    }

    if (!program && !tabErrors.length) {
      tabSummaries.push({ title, status: "skipped", rows: 0, note: "No exercise rows" });
      continue;
    }
    if (tabErrors.length) {
      tabErrors.sort((a, b) => a.row - b.row);
      errors.push(...tabErrors);
      tabSummaries.push({ title, status: "errors", programId: program?.id, programTitle: program?.title, rows: parsedRows.length });
      continue;
    }

    for (const [levelKey, content] of buildContent(program, parsedRows, warn)) {
      entries.set(`${program.id}|${levelKey}`, { programId: program.id, levelKey, tab: title, content });
    }
    tabSummaries.push({ title, status: "ok", programId: program.id, programTitle: program.title, rows: parsedRows.length });
  }

  return { entries, errors, warnings, tabs: tabSummaries };
}

// ---- CSV ---------------------------------------------------------------------------------------

export const MAX_CSV_BYTES = 2 * 1024 * 1024;

// CSV text -> rows of cell text. Handles quoted cells (with commas, quotes and line breaks inside),
// Windows line endings, a byte-order mark, and semicolon-separated files (some Excel locales).
export function parseCsv(text) {
  const src = String(text || "").replace(/^\uFEFF/, "");
  const firstLine = src.slice(0, src.search(/\r?\n|$/));
  const sep = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ";" : ",";
  const rows = [];
  let row = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cur += c;
    } else if (c === '"' && cur === "") quoted = true;
    else if (c === sep) {
      row.push(cur);
      cur = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(cur);
      rows.push(row);
      row = [];
      cur = "";
    } else cur += c;
  }
  if (cur !== "" || row.length) {
    row.push(cur);
    rows.push(row);
  }
  return rows;
}

// A whole uploaded file. Rows are grouped by program (any number of programs, in any order), and
// each program is checked on its own: one with errors is left out, the others can still be
// uploaded. Row numbers in errors are the file's own (the header is row 1), as a spreadsheet app
// shows them. Returns what parseGroups returns, plus `fileError` when the file can't be used at all.
export function parseProgramCsv(text, programList = builtInPrograms) {
  const empty = { entries: new Map(), errors: [], warnings: [], tabs: [] };
  const rows = parseCsv(text);
  const headerIndex = rows.findIndex((r) => r.some((c) => clean(c)));
  if (headerIndex === -1) return { ...empty, fileError: "The file is empty." };
  const header = rows[headerIndex];
  const colIndex = {};
  header.forEach((cell, i) => {
    const key = HEADER_LOOKUP.get(norm(cell));
    if (key && colIndex[key] === undefined) colIndex[key] = i;
  });
  const missing = UPLOAD_COLUMNS.filter((c) => c.required && colIndex[c.key] === undefined).map((c) => c.heading);
  if (missing.length) {
    return {
      ...empty,
      fileError: `Row ${headerIndex + 1} should be the column headings. Missing: ${missing.join(", ")}. Start from the template.`,
    };
  }

  // Group rows by program (resolved, so "5K" and "p8" land together), keeping row numbers.
  const groups = new Map();
  for (let i = headerIndex + 1; i < rows.length; i++) {
    const r = rows[i];
    if (!r.some((c) => clean(c))) continue;
    const raw = clean(r[colIndex.program]);
    const match = findProgram(raw, programList);
    const key = match ? `id:${match.id}` : `raw:${norm(raw)}`;
    if (!groups.has(key)) groups.set(key, { title: match?.title || raw || "(no program)", indices: [] });
    groups.get(key).indices.push(i);
  }
  const tabs = [...groups.values()].map((g) => {
    const sparse = Array.from({ length: rows.length }, () => []);
    sparse[headerIndex] = header;
    for (const i of g.indices) sparse[i] = rows[i];
    return { title: g.title, rows: sparse };
  });
  const parsed = parseGroups(tabs, programList);
  // The "Column not used" warning is about the file, so give it once, not once per program.
  const seen = new Set();
  parsed.warnings = parsed.warnings.filter((w) => {
    if (!w.message.startsWith("Column")) return true;
    if (seen.has(w.message)) return false;
    seen.add(w.message);
    w.tab = "File";
    return true;
  });
  parsed.errors.sort((a, b) => a.row - b.row);
  if (!tabs.length) return { ...parsed, fileError: "The file has headings but no exercise rows." };
  return parsed;
}

// Rows of one program -> Map levelKey -> { weeks }.
function buildContent(program, parsedRows, warn) {
  const byLevel = new Map();
  for (const p of parsedRows) {
    if (!byLevel.has(p.levelKey)) byLevel.set(p.levelKey, []);
    byLevel.get(p.levelKey).push(p);
  }
  const out = new Map();
  for (const [levelKey, rows] of byLevel) {
    const titles = new Map(builtInWeeks(program, levelKey).map((w) => [w.week, w]));
    const weeks = new Map();
    for (const p of rows) {
      if (!weeks.has(p.week)) weeks.set(p.week, { phase: "", phaseRow: 0, days: new Map() });
      const w = weeks.get(p.week);
      if (p.phase) {
        if (!w.phase) Object.assign(w, { phase: p.phase, phaseRow: p.rowNumber });
        else if (w.phase !== p.phase) warn(p.rowNumber, `Week ${p.week} already has month/phase "${w.phase}" (row ${w.phaseRow}); using that`);
      }
      if (!w.days.has(p.day)) w.days.set(p.day, { focus: "", focusRow: 0, equipment: "", equipmentRow: 0, items: [] });
      const d = w.days.get(p.day);
      for (const field of ["focus", "equipment"]) {
        if (!p[field]) continue;
        if (!d[field]) Object.assign(d, { [field]: p[field], [`${field}Row`]: p.rowNumber });
        else if (d[field] !== p[field]) {
          const label = field === "focus" ? "todays_focus" : "equipment";
          warn(p.rowNumber, `Week ${p.week} day ${p.day} already has ${label} "${d[field]}" (row ${d[`${field}Row`]}); using that`);
        }
      }
      d.items.push(p);
    }

    const weekList = [...weeks.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([week, w]) => {
        const base = titles.get(week);
        const days = [...w.days.entries()]
          .sort((a, b) => a[0] - b[0])
          .map(([day, d]) => {
            const sections = { warmup: [], exercises: [], cooldown: [] };
            const sorted = [...d.items].sort(
              (a, b) => (a.order ?? Infinity) - (b.order ?? Infinity) || a.rowNumber - b.rowNumber
            );
            for (const p of sorted) sections[p.section].push(p.item);
            return {
              day,
              ...(d.focus ? { label: d.focus } : {}),
              ...(d.equipment ? { equipment: splitEquipment(d.equipment) } : {}),
              ...sections,
            };
          });
        return {
          week,
          title: base?.title || `Week ${week}`,
          ...(base?.focus ? { focus: base.focus } : {}),
          ...(w.phase ? { phase: w.phase } : {}),
          days,
        };
      });
    out.set(levelKey, { weeks: weekList });
  }
  return out;
}

// ---- Comparing --------------------------------------------------------------------------------

const ITEM_FIELDS = ["name", "sets", "reps", "duration", "intensity", "rest", "notes", "videoUrl", "imageUrl"];

function normItem(item) {
  const out = {};
  for (const f of ITEM_FIELDS) {
    const v = item?.[f];
    if (v === undefined || v === null || v === "") continue;
    out[f] = f === "sets" ? Number(v) : String(v);
  }
  return out;
}

function normDay(day) {
  return {
    label: day?.label || "",
    equipment: Array.isArray(day?.equipment) ? day.equipment.map(String) : [],
    warmup: (day?.warmup || []).map(normItem),
    exercises: (day?.exercises || []).map(normItem),
    cooldown: (day?.cooldown || []).map(normItem),
  };
}

// JSON with object keys sorted, so content read back from the database (jsonb reorders keys)
// compares equal to the same content built from the file.
export function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value)
      .sort()
      .filter((k) => value[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${stableJson(value[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}
const same = (a, b) => stableJson(a) === stableJson(b);

function describeItem(item) {
  const bits = [];
  if (item.sets && item.reps) bits.push(`${item.sets} × ${item.reps}`);
  else if (item.reps) bits.push(item.reps);
  else if (item.sets) bits.push(`${item.sets} sets`);
  if (item.duration) bits.push(item.duration);
  if (item.rest) bits.push(`rest ${item.rest}`);
  return bits.length ? `${item.name} (${bits.join(", ")})` : item.name;
}

const FIELD_NAMES = {
  name: "name",
  sets: "sets",
  reps: "reps",
  duration: "time/distance",
  intensity: "intensity",
  rest: "rest",
  notes: "notes",
  videoUrl: "video",
  imageUrl: "image",
};

// What's different between two versions of a day, as short lines.
function dayDetails(before, after) {
  const lines = [];
  if (before.label !== after.label) {
    lines.push(after.label ? `Today's focus: ${before.label ? `"${before.label}" → ` : ""}"${after.label}"` : `Today's focus "${before.label}" removed`);
  }
  if (!same(before.equipment, after.equipment)) {
    lines.push(after.equipment.length ? `Equipment: ${after.equipment.join(", ")}` : "Equipment removed");
  }
  for (const s of SECTIONS) {
    const a = before[s];
    const b = after[s];
    const n = Math.max(a.length, b.length);
    for (let i = 0; i < n; i++) {
      const where = `${SECTION_TITLES[s]} #${i + 1}`;
      if (!a[i]) lines.push(`+ ${where}: ${describeItem(b[i])}`);
      else if (!b[i]) lines.push(`− ${where}: ${describeItem(a[i])}`);
      else if (!same(a[i], b[i])) {
        if (a[i].name !== b[i].name) lines.push(`~ ${where}: ${describeItem(a[i])} → ${describeItem(b[i])}`);
        else {
          const fields = ITEM_FIELDS.filter((f) => a[i][f] !== b[i][f]).map((f) => FIELD_NAMES[f]);
          lines.push(`~ ${where}: ${b[i].name}: ${fields.join(", ")} changed`);
        }
      }
    }
  }
  return lines;
}

// Week-by-week, day-by-day differences between two week lists.
export function diffWeeks(beforeWeeks, afterWeeks) {
  const days = [];
  const weekMap = (weeks) => new Map((weeks || []).map((w) => [w.week, w]));
  const a = weekMap(beforeWeeks);
  const b = weekMap(afterWeeks);
  const weekNumbers = [...new Set([...a.keys(), ...b.keys()])].sort((x, y) => x - y);
  const weeksAdded = [];
  const weeksRemoved = [];
  const phaseChanges = [];
  for (const wk of weekNumbers) {
    const wa = a.get(wk);
    const wb = b.get(wk);
    if (!wa) weeksAdded.push(wk);
    if (!wb) weeksRemoved.push(wk);
    if (wa && wb && (wa.phase || "") !== (wb.phase || "")) phaseChanges.push({ week: wk, from: wa.phase || "", to: wb.phase || "" });
    const da = new Map((wa?.days || []).map((d, i) => [d.day ?? i + 1, d]));
    const db = new Map((wb?.days || []).map((d, i) => [d.day ?? i + 1, d]));
    const dayNumbers = [...new Set([...da.keys(), ...db.keys()])].sort((x, y) => x - y);
    for (const d of dayNumbers) {
      const before = da.has(d) ? normDay(da.get(d)) : null;
      const after = db.has(d) ? normDay(db.get(d)) : null;
      if (!before) days.push({ week: wk, day: d, kind: "added", count: countItems(after), details: dayDetails(normDay(null), after) });
      else if (!after) days.push({ week: wk, day: d, kind: "removed", count: countItems(before), details: [] });
      else if (!same(before, after)) days.push({ week: wk, day: d, kind: "changed", details: dayDetails(before, after) });
    }
  }
  return { weeksAdded, weeksRemoved, phaseChanges, days };
}

const countItems = (d) => SECTIONS.reduce((n, s) => n + d[s].length, 0);

// The workouts members currently see for a program and level: the last upload's, or the built-in
// ones. `synced` is Map "<programId>|<levelKey>" -> content.
export function currentWeeks(program, levelKey, synced) {
  const own = synced.get(`${program.id}|${levelKey}`);
  if (own) return own.weeks || [];
  if (levelKey === FLAT_LEVEL) return builtInWeeks(program, FLAT_LEVEL);
  // A level + agency focus without its own workouts uses the level's.
  if (levelKey.includes(FOCUS_SEPARATOR)) return currentWeeks(program, parentLevelKey(levelKey), synced);
  if (program.levels) return program.levels[levelKey]?.weeks || [];
  // A level of a program whose levels share one set of workouts until an upload splits them.
  return synced.get(`${program.id}|${FLAT_LEVEL}`)?.weeks || program.weeks || [];
}

// The full plan for an upload: what each program/level in the file would change.
//   synced   Map "<programId>|<levelKey>" -> content, from program_sheet_content
// Returns { changes: [{ programId, levelKey, programTitle, before, after, diff, counts }], unchanged: [...],
//           notInFile: [{ programId, levelKey, programTitle }] }
export function planUpload(parsed, synced, programList = builtInPrograms) {
  const byId = new Map(programList.map((p) => [p.id, p]));
  const changes = [];
  const unchanged = [];
  for (const entry of [...parsed.entries.values()].sort((x, y) => (x.programId + x.levelKey).localeCompare(y.programId + y.levelKey))) {
    const program = byId.get(entry.programId);
    const beforeWeeks = currentWeeks(program, entry.levelKey, synced);
    const diff = diffWeeks(beforeWeeks, entry.content.weeks);
    const base = {
      programId: program.id,
      programTitle: program.title,
      levelKey: entry.levelKey,
      tab: entry.tab,
    };
    if (!diff.days.length && !diff.weeksAdded.length && !diff.weeksRemoved.length && !diff.phaseChanges.length) {
      // Same workouts. If the file matches the built-in ones exactly, nothing needs storing.
      const own = synced.get(`${program.id}|${entry.levelKey}`) || null;
      if (own && !same(own, entry.content)) {
        changes.push({ ...base, before: own, after: entry.content, diff, counts: { added: 0, changed: 0, removed: 0 } });
      } else unchanged.push(base);
      continue;
    }
    const counts = {
      added: diff.days.filter((d) => d.kind === "added").length,
      changed: diff.days.filter((d) => d.kind === "changed").length,
      removed: diff.days.filter((d) => d.kind === "removed").length,
    };
    const beforeMax = Math.max(0, ...beforeWeeks.map((w) => w.week));
    const afterMax = Math.max(0, ...entry.content.weeks.map((w) => w.week));
    changes.push({
      ...base,
      before: synced.get(`${program.id}|${entry.levelKey}`) || null,
      after: entry.content,
      diff,
      counts,
      ...(afterMax < beforeMax ? { shorter: { from: beforeMax, to: afterMax } } : {}),
    });
  }
  const notInFile = [];
  for (const key of synced.keys()) {
    if (parsed.entries.has(key)) continue;
    const [programId, levelKey] = key.split("|");
    notInFile.push({ programId, levelKey, programTitle: byId.get(programId)?.title || programId });
  }
  return { changes, unchanged, notInFile };
}

// A short record of an upload for the log.
export function summarizePlan(plan) {
  const totals = { added: 0, changed: 0, removed: 0 };
  const programs = plan.changes.map((c) => {
    for (const k of Object.keys(totals)) totals[k] += c.counts[k];
    return {
      programId: c.programId,
      programTitle: c.programTitle,
      level: c.levelKey === FLAT_LEVEL ? null : c.levelKey,
      ...c.counts,
      weeksAdded: c.diff.weeksAdded,
      weeksRemoved: c.diff.weeksRemoved,
      days: c.diff.days.slice(0, 60).map((d) => `${d.kind === "added" ? "+" : d.kind === "removed" ? "−" : "~"} Week ${d.week} Day ${d.day}`),
    };
  });
  return { totals, programs };
}

// ---- Showing uploaded workouts in the app --------------------------------------------------------

// The program as members see it once uploaded content is applied. Only `weeks`, `levels` and
// `duration` change; enrollment and progress fields are left exactly as they are.
//   rows  [{ program_id, level_key, content }]
export function withUploadedContent(program, rows, original = builtInPrograms.find((p) => p.id === program.id)) {
  if (!original || program.kind === "pilates") return program;
  // Start from the built-in workouts, so an upload that was undone stops showing.
  const next = {
    ...program,
    weeks: original.weeks,
    levels: original.levels,
    duration: original.duration,
    focusWeeks: undefined,
    ownLevels: undefined,
  };
  const mine = rows.filter((r) => r.program_id === program.id && r.content?.weeks);
  if (!mine.length) return next;
  const flat = mine.find((r) => r.level_key === FLAT_LEVEL)?.content.weeks;
  const focused = mine.filter((r) => r.level_key.includes(FOCUS_SEPARATOR));
  if (focused.length) next.focusWeeks = Object.fromEntries(focused.map((r) => [r.level_key, r.content.weeks]));
  const leveled = mine.filter((r) => r.level_key !== FLAT_LEVEL && !r.level_key.includes(FOCUS_SEPARATOR));
  if (flat) next.weeks = flat;
  if (leveled.length) {
    // Levels with workouts of their own (the rest show the shared ones).
    next.ownLevels = leveled.map((r) => r.level_key);
    const levels = {};
    if (original.levels) Object.assign(levels, original.levels);
    else for (const l of getLevelOrder(original.category)) levels[l] = { weeks: flat || original.weeks || [] };
    for (const r of leveled) levels[r.level_key] = { ...(levels[r.level_key] || {}), weeks: r.content.weeks };
    next.levels = levels;
  }
  const allWeeks = [
    ...(next.levels ? Object.values(next.levels).flatMap((l) => l.weeks || []) : next.weeks || []),
    ...Object.values(next.focusWeeks || {}).flat(),
  ];
  const maxWeek = Math.max(0, ...allWeeks.map((w) => w.week));
  if (maxWeek) next.duration = maxWeek;
  return next;
}
