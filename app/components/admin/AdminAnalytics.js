"use client";

import { EVENT_SHARES_MIGRATION, SHARE_METHODS, SHARE_METHOD_LABELS } from "@/app/lib/eventShare";
import { useEffect, useMemo, useState } from "react";
import { authFetch } from "@/app/lib/authFetch";
import { CHALLENGE_CATEGORIES } from "@/app/lib/challengeCategories";
import { challengeToday } from "@/app/lib/runningGoals";

// /admin/analytics: how challenges are doing. Numbers come from app/lib/server/challengeAnalytics.js
// (definitions there and in DEFINITIONS below). Every chart has a table view, and every table
// exports to CSV.

// Category colors follow the category (never its rank), in CHALLENGE_CATEGORIES order: --viz-1..5
// in globals.css, validated for color-vision deficiency in light and dark.
const CATEGORY_NAMES = CHALLENGE_CATEGORIES.map((c) => c.name);
const colorOf = (category) => {
  const i = CATEGORY_NAMES.indexOf(category);
  return i >= 0 && i < 5 ? `var(--viz-${i + 1})` : "var(--muted-3)";
};

const DEFINITIONS = [
  ["Joined", "members who joined (including those who later left, once the analytics SQL has run)"],
  ["Still in", "joined and didn't leave or get removed"],
  ["Completion", "finished ÷ still in (goal reached, or result/video submitted)"],
  ["Never logged", "still in with no log or result ÷ still in"],
  ["Avg progress", "share of the goal or target reached, capped at 100%, averaged over members still in"],
  ["Drop-off", "among members still in who didn't finish: the most common progress band, and the median day of the challenge they last logged"],
  ["Repeat", "members in one week (or month) of a sport who also joined the next one"],
  ["In range", "a challenge counts when it starts inside the dates; trends count joins and finishes on those dates"],
];

const fmtPct = (x) => (x == null ? "—" : `${x}%`);
const fmtNum = (x) => (x == null ? "—" : Number(x).toLocaleString());
const shiftDay = (day, days) => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
function bucketLabel(bucket, granularity) {
  const [y, m, d] = bucket.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d || 1));
  return granularity === "month"
    ? date.toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" })
    : date.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

// --- CSV ----------------------------------------------------------------------------------------

function downloadCsv(filename, columns, rows) {
  const cell = (v) => {
    const s = v == null ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const text = [columns.map((c) => cell(c.label)).join(","), ...rows.map((r) => columns.map((c) => cell(c.csv ? c.csv(r) : r[c.key])).join(","))].join("\n");
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

// --- pieces -------------------------------------------------------------------------------------

function Card({ title, subtitle, actions, children }) {
  return (
    <section className="rounded-2xl border border-border-subtle bg-surface p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-extrabold text-foreground">{title}</h2>
          {subtitle && <p className="mt-0.5 text-[11px] text-muted-2">{subtitle}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      <div className="mt-3">{children}</div>
    </section>
  );
}

function SmallButton({ active, onClick, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`min-h-8 rounded-full border px-3 text-[11px] font-semibold ${
        active ? "border-foreground bg-foreground text-background" : "border-border-subtle text-muted hover:text-foreground"
      }`}
    >
      {children}
    </button>
  );
}

function ViewToggle({ view, setView }) {
  return (
    <div className="flex gap-1" role="group" aria-label="View">
      <SmallButton active={view === "chart"} onClick={() => setView("chart")}>
        Chart
      </SmallButton>
      <SmallButton active={view === "table"} onClick={() => setView("table")}>
        Table
      </SmallButton>
    </div>
  );
}

// Event shares (app/lib/eventShare.js), per event and method.
const SHARE_COLUMNS = [
  { key: "title", label: "Event" },
  { key: "total", label: "Shares", align: "right" },
  ...SHARE_METHODS.map((m) => ({ key: m, label: SHARE_METHOD_LABELS[m], align: "right", render: (r) => r.byMethod?.[m] || 0, csv: (r) => r.byMethod?.[m] || 0, sortValue: (r) => r.byMethod?.[m] || 0 })),
];

function Stat({ label, value, sub }) {
  return (
    <div className="rounded-2xl border border-border-subtle bg-surface p-3">
      <p className="text-[10px] font-bold uppercase tracking-wide text-muted-2">{label}</p>
      <p className="mt-1 text-xl font-extrabold text-foreground">{value}</p>
      {sub && <p className="text-[11px] text-muted-2">{sub}</p>}
    </div>
  );
}

// A sortable table. `columns`: [{ key, label, render?, csv?, align?, sortValue? }].
function DataTable({ columns, rows, initialSort, emptyText = "No data in this range." }) {
  const [sort, setSort] = useState(initialSort || { key: null, dir: "desc" });
  const sorted = useMemo(() => {
    if (!sort.key) return rows;
    const col = columns.find((c) => c.key === sort.key);
    const value = (r) => (col?.sortValue ? col.sortValue(r) : r[sort.key]);
    return [...rows].sort((a, b) => {
      const x = value(a);
      const y = value(b);
      if (x == null && y == null) return 0;
      if (x == null) return 1;
      if (y == null) return -1;
      const cmp = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
      return sort.dir === "asc" ? cmp : -cmp;
    });
  }, [rows, columns, sort]);
  if (rows.length === 0) return <p className="text-xs text-muted-2">{emptyText}</p>;
  return (
    <div className="-mx-4 overflow-x-auto px-4">
      <table className="w-full min-w-max border-collapse text-left text-xs">
        <thead>
          <tr className="border-b border-border-subtle">
            {columns.map((c) => {
              const active = sort.key === c.key;
              return (
                <th
                  key={c.key}
                  scope="col"
                  aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}
                  className={`whitespace-nowrap py-2 pr-4 font-semibold text-muted ${c.align === "right" ? "text-right" : ""}`}>
                  <button
                    type="button"
                    onClick={() => setSort({ key: c.key, dir: active && sort.dir === "desc" ? "asc" : "desc" })}
                    className="hover:text-foreground"
                  >
                    {c.label}
                    {active ? (sort.dir === "asc" ? " ↑" : " ↓") : ""}
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {sorted.map((r, i) => (
            <tr key={r.id || r.key || r.bucket || r.series || r.category || i} className="border-b border-border-subtle/60">
              {columns.map((c) => (
                <td key={c.key} className={`whitespace-nowrap py-2 pr-4 text-foreground-secondary ${c.align === "right" ? "text-right tabular-nums" : ""}`}>
                  {c.render ? c.render(r) : r[c.key] ?? "—"}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Legend: a swatch next to each name, names in text ink.
function Legend({ names }) {
  return (
    <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-foreground-secondary">
      {names.map((name) => (
        <li key={name} className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: colorOf(name) }} aria-hidden />
          {name}
        </li>
      ))}
    </ul>
  );
}

// Stacked columns: one per week/month, a segment per category (2px gaps), hover for the numbers.
function StackedColumns({ data, categories, granularity, metric }) {
  const [hover, setHover] = useState(null);
  const totals = data.map((d) => categories.reduce((s, c) => s + (d[metric][c] || 0), 0));
  const max = Math.max(1, ...totals);
  const ticks = [max, Math.round(max / 2), 0];
  if (data.length === 0) return <p className="text-xs text-muted-2">No {metric} in this range.</p>;
  return (
    <div>
      {categories.length > 1 && <Legend names={categories} />}
      <div className="relative flex h-56 gap-2">
        <div className="flex w-8 shrink-0 flex-col justify-between pb-5 text-right text-[10px] tabular-nums text-muted-2" aria-hidden>
          {ticks.map((t, i) => (
            <span key={i}>{t.toLocaleString()}</span>
          ))}
        </div>
        <div className="relative flex min-w-0 flex-1 flex-col">
          <div className="pointer-events-none absolute inset-x-0 top-0 bottom-5 flex flex-col justify-between" aria-hidden>
            {ticks.map((_, i) => (
              <div key={i} className="border-t border-border-subtle/60" />
            ))}
          </div>
          <div className="relative flex flex-1 items-end gap-1 overflow-hidden">
            {data.map((d, i) => (
              <div
                key={d.bucket}
                className="flex h-full min-w-0 flex-1 flex-col justify-end"
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
                tabIndex={0}
                aria-label={`${bucketLabel(d.bucket, granularity)}: ${totals[i]} ${metric}`}
              >
                <div className="flex flex-col-reverse gap-[2px]" style={{ height: `${(totals[i] / max) * 100}%` }}>
                  {categories.map((c) =>
                    d[metric][c] ? (
                      <div
                        key={c}
                        className="w-full first:rounded-b-none last:rounded-t-[4px]"
                        style={{ flexGrow: d[metric][c], flexBasis: 0, minHeight: 2, background: colorOf(c), opacity: hover == null || hover === i ? 1 : 0.55 }}
                      />
                    ) : null
                  )}
                </div>
              </div>
            ))}
          </div>
          <div className="flex h-5 gap-1 pt-1" aria-hidden>
            {data.map((d, i) => (
              <span key={d.bucket} className="min-w-0 flex-1 truncate text-center text-[10px] text-muted-2">
                {data.length <= 14 || i % Math.ceil(data.length / 12) === 0 ? bucketLabel(d.bucket, granularity) : ""}
              </span>
            ))}
          </div>
          {hover != null && (
            <div
              className="pointer-events-none absolute top-0 z-10 w-44 rounded-xl border border-border-subtle bg-surface-raised p-2.5 text-[11px] shadow-lg"
              style={{ left: `min(calc(${((hover + 0.5) / data.length) * 100}% + 8px), calc(100% - 11rem))` }}
            >
              <p className="font-bold text-foreground">
                {granularity === "week" ? "Week of " : ""}
                {bucketLabel(data[hover].bucket, granularity)}
              </p>
              {categories
                .filter((c) => data[hover][metric][c])
                .map((c) => (
                  <p key={c} className="mt-1 flex items-center gap-1.5 text-foreground-secondary">
                    <span className="h-2 w-2 rounded-sm" style={{ background: colorOf(c) }} aria-hidden />
                    <span className="flex-1">{c}</span>
                    <span className="tabular-nums">{data[hover][metric][c]}</span>
                  </p>
                ))}
              <p className="mt-1 border-t border-border-subtle pt-1 text-right font-semibold text-foreground">Total {totals[hover]}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// Horizontal bars, one series (no legend): label, bar, value; hover shows the detail line.
function HBars({ rows, valueKey, label, detail, colorBy }) {
  const [hover, setHover] = useState(null);
  const max = Math.max(1, ...rows.map((r) => r[valueKey] || 0));
  if (rows.length === 0) return <p className="text-xs text-muted-2">No data in this range.</p>;
  return (
    <ul className="space-y-2">
      {rows.map((r, i) => (
        <li
          key={r.key}
          className="relative"
          onMouseEnter={() => setHover(i)}
          onMouseLeave={() => setHover(null)}
          onFocus={() => setHover(i)}
          onBlur={() => setHover(null)}
          tabIndex={0}
        >
          <div className="flex items-baseline justify-between gap-3 text-[11px]">
            <span className="truncate text-foreground-secondary">{label(r)}</span>
            <span className="shrink-0 font-semibold tabular-nums text-foreground">{fmtNum(r[valueKey])}</span>
          </div>
          <div className="mt-1 h-2.5 w-full rounded-r-[4px]">
            <div
              className="h-full rounded-r-[4px]"
              style={{ width: `${Math.max(1, ((r[valueKey] || 0) / max) * 100)}%`, background: colorBy ? colorBy(r) : "var(--viz-1)" }}
            />
          </div>
          {hover === i && detail && <p className="mt-1 text-[11px] text-muted">{detail(r)}</p>}
        </li>
      ))}
    </ul>
  );
}

// --- page ---------------------------------------------------------------------------------------

const CHALLENGE_COLUMNS = [
  { key: "title", label: "Challenge" },
  { key: "category", label: "Category" },
  { key: "sport", label: "Sport" },
  { key: "start", label: "Starts" },
  { key: "status", label: "Status" },
  { key: "joined", label: "Joined", align: "right" },
  { key: "stillIn", label: "Still in", align: "right" },
  { key: "left", label: "Left", align: "right" },
  { key: "finished", label: "Finished", align: "right" },
  { key: "completionRate", label: "Completion", align: "right", render: (r) => fmtPct(r.completionRate) },
  { key: "neverLoggedRate", label: "Never logged", align: "right", render: (r) => fmtPct(r.neverLoggedRate) },
  { key: "avgProgress", label: "Avg progress", align: "right", render: (r) => fmtPct(r.avgProgress) },
  {
    key: "dropOffBand",
    label: "Drop-off",
    render: (r) => (r.dropOffBand ? `${r.dropOffBand}${r.medianLastLogDay != null ? ` · last log day ${r.medianLastLogDay}` : ""}` : "—"),
    csv: (r) => r.dropOffBand || "",
  },
  { key: "medianLastLogDay", label: "Median last log day", align: "right" },
  { key: "fromSuggestion", label: "From program", align: "right" },
  { key: "disputes", label: "Disputes", align: "right", render: (r) => (r.disputes ? `${r.disputes}${r.disputesUpheld ? ` (${r.disputesUpheld} upheld)` : ""}` : "0"), csv: (r) => r.disputes },
  { key: "disputesUpheld", label: "Disputes upheld", align: "right" },
  { key: "flaggedResults", label: "Flagged", align: "right", render: (r) => (r.flaggedResults ? `${r.flaggedResults}${r.invalidResults ? ` (${r.invalidResults} invalid)` : ""}` : "0"), csv: (r) => r.flaggedResults },
  { key: "invalidResults", label: "Invalid", align: "right" },
];
// On screen the combined columns already show these.
const HIDDEN_ON_SCREEN = new Set(["medianLastLogDay", "disputesUpheld", "invalidResults"]);

const GROUP_COLUMNS = (keyLabel) => [
  { key: "key", label: keyLabel },
  { key: "challenges", label: "Challenges", align: "right" },
  { key: "joined", label: "Joined", align: "right" },
  { key: "stillIn", label: "Still in", align: "right" },
  { key: "finished", label: "Finished", align: "right" },
  { key: "completionRate", label: "Completion", align: "right", render: (r) => fmtPct(r.completionRate) },
  { key: "neverLoggedRate", label: "Never logged", align: "right", render: (r) => fmtPct(r.neverLoggedRate) },
  { key: "avgProgress", label: "Avg progress", align: "right", render: (r) => fmtPct(r.avgProgress) },
  { key: "disputes", label: "Disputes", align: "right" },
  { key: "flaggedResults", label: "Flagged", align: "right" },
];

const REPEAT_COLUMNS = [
  { key: "series", label: "Series" },
  { key: "members", label: "Members", align: "right" },
  { key: "membersInSeveral", label: "In 2+ periods", align: "right" },
  { key: "eligible", label: "Periods joined", align: "right" },
  { key: "joinedNext", label: "Joined the next", align: "right" },
  { key: "repeatRate", label: "Repeat rate", align: "right", render: (r) => fmtPct(r.repeatRate) },
];

const CONVERSION_COLUMNS = [
  { key: "category", label: "Challenge category" },
  { key: "shownEvents", label: "Times shown", align: "right" },
  { key: "membersShown", label: "Members shown", align: "right" },
  { key: "membersDismissed", label: "Said “Not now”", align: "right" },
  { key: "membersJoined", label: "Members joined", align: "right" },
  { key: "joins", label: "Joins", align: "right" },
  { key: "conversionRate", label: "Conversion", align: "right", render: (r) => fmtPct(r.conversionRate) },
];

export default function AdminAnalytics() {
  const today = challengeToday();
  const [range, setRange] = useState({ from: shiftDay(today, -90), to: today, granularity: "week" });
  const [state, setState] = useState({ loading: true, data: null, error: null });
  const [trendMetric, setTrendMetric] = useState("joins");
  const [views, setViews] = useState({ trend: "chart", categories: "chart", tiers: "chart" });
  const [categoryFilter, setCategoryFilter] = useState("All");
  const setView = (k) => (v) => setViews((prev) => ({ ...prev, [k]: v }));

  useEffect(() => {
    let cancelled = false;
    const qs = new URLSearchParams(range).toString();
    authFetch(`/api/admin/analytics?${qs}`)
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        setState(res.ok ? { loading: false, data, error: null } : { loading: false, data: null, error: data.error || "Couldn't load analytics." });
      })
      .catch(() => !cancelled && setState({ loading: false, data: null, error: "Couldn't reach the server." }));
    return () => {
      cancelled = true;
    };
  }, [range]);

  const update = (patch) => {
    setState((s) => ({ ...s, loading: true }));
    setRange((r) => ({ ...r, ...patch }));
  };
  const data = state.data;
  const presets = [
    ["30 days", 30],
    ["90 days", 90],
    ["1 year", 365],
  ];
  const trendCategories = data
    ? CATEGORY_NAMES.filter((c) => data.trends.some((t) => t.joins[c] || t.finishes[c]))
    : [];
  const rows = data ? data.rows.filter((r) => categoryFilter === "All" || r.category === categoryFilter) : [];
  const fileSuffix = `${range.from}_to_${range.to}`;
  const trendColumns = [
    { key: "bucket", label: range.granularity === "week" ? "Week of" : "Month", render: (r) => bucketLabel(r.bucket, range.granularity) },
    ...trendCategories.map((c) => ({ key: c, label: c, align: "right", render: (r) => r[trendMetric][c] || 0, csv: (r) => r[trendMetric][c] || 0, sortValue: (r) => r[trendMetric][c] || 0 })),
    {
      key: "total",
      label: "Total",
      align: "right",
      render: (r) => trendCategories.reduce((s, c) => s + (r[trendMetric][c] || 0), 0),
      csv: (r) => trendCategories.reduce((s, c) => s + (r[trendMetric][c] || 0), 0),
      sortValue: (r) => trendCategories.reduce((s, c) => s + (r[trendMetric][c] || 0), 0),
    },
  ];
  const csvButton = (name, columns, list) => (
    <button
      type="button"
      onClick={() => downloadCsv(`${name}_${fileSuffix}.csv`, columns, list)}
      disabled={!list?.length}
      className="min-h-8 rounded-full border border-border-subtle px-3 text-[11px] font-semibold text-muted hover:text-foreground disabled:opacity-40"
    >
      CSV
    </button>
  );

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-extrabold text-foreground">Analytics</h1>
        <p className="mt-1 text-sm text-muted-2">Challenge joins, completion, drop-off, repeat members, program conversion, disputes and flags.</p>
      </div>

      {/* Filters: one row above everything they control. */}
      <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-border-subtle bg-surface p-3">
        <label className="text-[11px] font-semibold text-muted">
          From
          <input
            type="date"
            value={range.from}
            max={range.to}
            onChange={(e) => e.target.value && update({ from: e.target.value })}
            className="mt-1 block rounded-lg border border-border-subtle bg-background px-2 py-1.5 text-xs text-foreground"
          />
        </label>
        <label className="text-[11px] font-semibold text-muted">
          To
          <input
            type="date"
            value={range.to}
            min={range.from}
            onChange={(e) => e.target.value && update({ to: e.target.value })}
            className="mt-1 block rounded-lg border border-border-subtle bg-background px-2 py-1.5 text-xs text-foreground"
          />
        </label>
        <div className="flex gap-1" role="group" aria-label="Quick ranges">
          {presets.map(([label, days]) => (
            <SmallButton key={label} active={range.to === today && range.from === shiftDay(today, -days)} onClick={() => update({ from: shiftDay(today, -days), to: today })}>
              {label}
            </SmallButton>
          ))}
        </div>
        <div className="flex gap-1" role="group" aria-label="Trend grouping">
          <SmallButton active={range.granularity === "week"} onClick={() => update({ granularity: "week" })}>
            By week
          </SmallButton>
          <SmallButton active={range.granularity === "month"} onClick={() => update({ granularity: "month" })}>
            By month
          </SmallButton>
        </div>
        {state.loading && <span className="text-[11px] text-muted-2">Loading…</span>}
      </div>

      {state.error && <p className="text-sm text-rival-red">{state.error}</p>}

      {data?.missing?.length > 0 && (
        <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-500">
          Run <code>20261221000000_challenge_analytics.sql</code> to see everything:{" "}
          {data.missing.includes("joinHistory") && "members who left a challenge aren't counted yet. "}
          {data.missing.includes("suggestionEvents") && "Program suggestion views and “Not now” taps aren't recorded yet (joins from it still are)."}
        </p>
      )}

      {data && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
            <Stat label="Challenges" value={fmtNum(data.totals.challenges)} sub="started in range" />
            <Stat label="Joined" value={fmtNum(data.totals.joined)} sub={`${fmtNum(data.totals.stillIn)} still in`} />
            <Stat label="Completion" value={fmtPct(data.totals.completionRate)} sub={`${fmtNum(data.totals.finished)} finished`} />
            <Stat label="Never logged" value={fmtPct(data.totals.neverLoggedRate)} />
            <Stat label="From programs" value={fmtNum(data.totals.fromSuggestion)} sub="joins from the suggestion" />
            <Stat label="Disputes" value={fmtNum(data.totals.disputes)} />
            <Stat label="Flagged results" value={fmtNum(data.totals.flaggedResults)} />
          </div>

          <Card
            title={trendMetric === "joins" ? "Joins over time" : "Finishes over time"}
            subtitle={`By ${range.granularity}, by category`}
            actions={
              <>
                <div className="flex gap-1" role="group" aria-label="Measure">
                  <SmallButton active={trendMetric === "joins"} onClick={() => setTrendMetric("joins")}>
                    Joins
                  </SmallButton>
                  <SmallButton active={trendMetric === "finishes"} onClick={() => setTrendMetric("finishes")}>
                    Finishes
                  </SmallButton>
                </div>
                <ViewToggle view={views.trend} setView={setView("trend")} />
                {csvButton(`challenge_${trendMetric}_by_${range.granularity}`, trendColumns, data.trends)}
              </>
            }
          >
            {views.trend === "chart" ? (
              <StackedColumns data={data.trends} categories={trendCategories} granularity={range.granularity} metric={trendMetric} />
            ) : (
              <DataTable columns={trendColumns} rows={data.trends} />
            )}
          </Card>

          <div className="grid gap-5 lg:grid-cols-2">
            <Card
              title="Most popular categories"
              subtitle="Joins; hover for completion"
              actions={
                <>
                  <ViewToggle view={views.categories} setView={setView("categories")} />
                  {csvButton("challenge_categories", GROUP_COLUMNS("Category"), data.byCategory)}
                </>
              }
            >
              {views.categories === "chart" ? (
                <HBars
                  rows={data.byCategory}
                  valueKey="joined"
                  label={(r) => r.key}
                  colorBy={(r) => colorOf(r.key)}
                  detail={(r) => `${r.challenges} challenges · completion ${fmtPct(r.completionRate)} · never logged ${fmtPct(r.neverLoggedRate)} · avg progress ${fmtPct(r.avgProgress)}`}
                />
              ) : (
                <DataTable columns={GROUP_COLUMNS("Category")} rows={data.byCategory} />
              )}
            </Card>
            <Card
              title="Most popular tiers"
              subtitle="Top 10 by joins, every period combined"
              actions={
                <>
                  <ViewToggle view={views.tiers} setView={setView("tiers")} />
                  {csvButton("challenge_tiers", GROUP_COLUMNS("Tier"), data.byTier)}
                </>
              }
            >
              {views.tiers === "chart" ? (
                <HBars
                  rows={data.byTier.slice(0, 10)}
                  valueKey="joined"
                  label={(r) => r.key}
                  colorBy={(r) => colorOf(r.key.split(" · ")[0])}
                  detail={(r) => `${r.challenges} periods · completion ${fmtPct(r.completionRate)} · avg progress ${fmtPct(r.avgProgress)}`}
                />
              ) : (
                <DataTable columns={GROUP_COLUMNS("Tier")} rows={data.byTier} />
              )}
            </Card>
          </div>

          <Card
            title="Every challenge"
            subtitle="Click a column to sort. Drop-off is where members who didn't finish stalled."
            actions={
              <>
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  aria-label="Category"
                  className="min-h-8 rounded-full border border-border-subtle bg-background px-3 text-[11px] font-semibold text-foreground"
                >
                  {["All", ...CATEGORY_NAMES].map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
                {csvButton("challenges", CHALLENGE_COLUMNS, rows)}
              </>
            }
          >
            <DataTable columns={CHALLENGE_COLUMNS.filter((c) => !HIDDEN_ON_SCREEN.has(c.key))} rows={rows} initialSort={{ key: "start", dir: "desc" }} />
          </Card>

          <div className="grid gap-5 lg:grid-cols-2">
            <Card title="Repeat participants" subtitle="Goal challenges: joined again the next week / month" actions={csvButton("repeat_participants", REPEAT_COLUMNS, data.repeat)}>
              <DataTable columns={REPEAT_COLUMNS} rows={data.repeat} />
            </Card>
            <Card title="Program → challenge conversion" subtitle="The “Want to compete while you train?” suggestion" actions={csvButton("program_conversion", CONVERSION_COLUMNS, data.conversion)}>
              <DataTable columns={CONVERSION_COLUMNS} rows={data.conversion} emptyText="No suggestions shown or joins from them in this range." />
            </Card>
          </div>

          <Card
            title="Disputes and flags"
            subtitle="Challenges with any dispute or flagged result"
            actions={csvButton(
              "disputes_and_flags",
              CHALLENGE_COLUMNS.filter((c) => ["title", "category", "start", "disputes", "disputesUpheld", "flaggedResults", "invalidResults"].includes(c.key)),
              rows.filter((r) => r.disputes || r.flaggedResults)
            )}
          >
            <DataTable
              columns={CHALLENGE_COLUMNS.filter((c) => ["title", "category", "start", "disputes", "flaggedResults", "joined"].includes(c.key))}
              rows={rows.filter((r) => r.disputes || r.flaggedResults)}
              initialSort={{ key: "disputes", dir: "desc" }}
              emptyText="No disputes or flagged results in this range."
            />
          </Card>

          <Card
            title="Event shares"
            subtitle={
              data.eventShares?.ready
                ? `Explore events shared by members: ${data.eventShares.total.toLocaleString()} in this range`
                : `Counting starts once supabase/migrations/${EVENT_SHARES_MIGRATION} has run in Supabase.`
            }
            actions={csvButton("event_shares", SHARE_COLUMNS, data.eventShares?.events || [])}
          >
            {data.eventShares?.ready && (
              <div className="mb-3 grid grid-cols-3 gap-2 sm:grid-cols-6" data-testid="event-share-methods">
                {SHARE_METHODS.map((m) => (
                  <Stat key={m} label={SHARE_METHOD_LABELS[m]} value={(data.eventShares.byMethod[m] || 0).toLocaleString()} />
                ))}
              </div>
            )}
            <DataTable columns={SHARE_COLUMNS} rows={data.eventShares?.events || []} initialSort={{ key: "total", dir: "desc" }} emptyText="No event shares in this range." />
          </Card>

          <details className="rounded-2xl border border-border-subtle bg-surface p-4 text-xs text-muted">
            <summary className="cursor-pointer font-semibold text-foreground">How these are counted</summary>
            <dl className="mt-2 space-y-1">
              {DEFINITIONS.map(([term, text]) => (
                <div key={term}>
                  <dt className="inline font-semibold text-foreground-secondary">{term}: </dt>
                  <dd className="inline">{text}</dd>
                </div>
              ))}
            </dl>
          </details>
        </>
      )}
    </div>
  );
}
