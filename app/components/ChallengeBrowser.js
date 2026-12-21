"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import TopBar from "@/app/components/TopBar";
import BottomNav from "@/app/components/BottomNav";
import CategoryIcon from "@/app/components/CategoryIcon";
import { whenLabel } from "@/app/components/ChallengeCards";
import { useChallenges } from "@/app/lib/ChallengesContext";
import { useAuth } from "@/app/lib/AuthContext";
import { CHALLENGE_CATEGORIES, canOpenChallenge, canOpenChallengeCategory } from "@/app/lib/challengeCategories";
import {
  CATEGORY_FILTERS,
  JOINED_FILTERS,
  LENGTH_FILTERS,
  SECTION_SIZE,
  TYPE_FILTERS,
  browseUrl,
  challengeLength,
  challengeType,
  isListed,
  isPast,
  matchesFilters,
  orderChallenges,
  pinRank,
} from "@/app/lib/challengeLayout";

const TYPE_LABEL = Object.fromEntries(TYPE_FILTERS.map((t) => [t.key, t.label]));
const LENGTH_LABEL = Object.fromEntries(LENGTH_FILTERS.map((t) => [t.key, t.label]));

export function ComingSoonBadge() {
  return <span className="shrink-0 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-400">Coming Soon</span>;
}

// One dropdown filter. `value` is a list of keys (empty = All). "See all" links can open the menu
// with more than one key (Compete: Max reps + For time); that combination shows as its own option.
function Select({ label, value, options, onChange, testId, extra }) {
  const current = value.join(",");
  const known = current === "" || options.some((o) => o.key === current) || extra?.key === current;
  const combined = known ? null : { key: current, label: value.map((k) => options.find((o) => o.key === k)?.label || k).join(" + ") };
  return (
    <label className="block min-w-0">
      <span className="text-label uppercase text-muted-2">{label}</span>
      <span className="relative mt-1.5 block">
        <select
          value={current}
          onChange={(e) => onChange(e.target.value ? e.target.value.split(",") : [])}
          data-testid={testId}
          className="min-h-11 w-full appearance-none rounded-xl border border-border-subtle bg-surface py-2 pl-3 pr-8 text-body font-semibold text-foreground focus:border-rival-red focus:outline-none"
        >
          <option value="">All</option>
          {options.map((o) => (
            <option key={o.key} value={o.key}>
              {o.label}
            </option>
          ))}
          {combined && <option value={combined.key}>{combined.label}</option>}
          {extra && <option value={extra.key}>{extra.label}</option>}
        </select>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-muted-2" aria-hidden>
          <path d="m6 9 6 6 6-6" />
        </svg>
      </span>
    </label>
  );
}

const CATEGORY_OPTIONS = CATEGORY_FILTERS.map((name) => ({ key: name, label: name }));

function ResultRow({ c, onOpen }) {
  const type = challengeType(c);
  const length = challengeLength(c);
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(c.id)}
        className="flex w-full items-center gap-3 rounded-2xl border border-border-subtle bg-surface px-3.5 py-3 text-left"
        data-testid="browse-result"
      >
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rival-red/10 text-rival-red">
          <CategoryIcon category={c.category} size={20} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-body font-semibold text-foreground">{c.title}</span>
          <span className="block truncate text-meta text-muted-2">
            {c.ended ? `Ended ${c.endDate}` : whenLabel(c)} · {c.participants.toLocaleString()} joined
          </span>
          <span className="mt-1 flex flex-wrap gap-1.5">
            <span className="rounded-full bg-surface-raised px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-muted">{TYPE_LABEL[type]}</span>
            {length && <span className="rounded-full bg-surface-raised px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-muted">{LENGTH_LABEL[length]}</span>}
            {pinRank(c) >= 0 && <span className="rounded-full bg-rival-red/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-rival-red">Featured</span>}
          </span>
        </span>
        {c.joined && <span className="shrink-0 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold uppercase text-emerald-400">Joined</span>}
      </button>
    </li>
  );
}

// The full challenge menu (/challenges/browse): dropdown filters (category, type, length, status)
// and results grouped by category with counts. Categories that haven't launched still show,
// with their Coming Soon badge (trainer/admin accounts see their challenges). The filters live in
// the URL, so "See all" links open it filtered and Back returns to the same view.
export default function ChallengeBrowser({ initial }) {
  const router = useRouter();
  const { challenges } = useChallenges();
  const { user } = useAuth();
  const isTrainer = Boolean(user?.isTrainer);
  const [filters, setFilters] = useState(initial);
  const [now] = useState(() => Date.now());
  // Each category shows its first few challenges; the rest open under it on tap.
  const [expanded, setExpanded] = useState({});

  const update = (patch) => {
    const next = { ...filters, ...patch };
    setFilters(next);
    router.replace(browseUrl(next), { scroll: false });
  };
  const active = filters.categories.length + filters.type.length + filters.length.length + (filters.joined ? 1 : 0) + (filters.past ? 1 : 0) > 0;
  // Status: All / Joined / Not joined. "Ended" is offered only when the Past Challenges "See all"
  // link opened the menu.
  const status = filters.past ? ["past"] : filters.joined ? [filters.joined] : [];
  const setStatus = ([v]) => update({ joined: v === "yes" || v === "no" ? v : null, past: v === "past" });

  const groups = useMemo(() => {
    const pool = challenges.filter((c) => canOpenChallenge(c, isTrainer) && (filters.past ? isPast(c) : isListed(c)) && matchesFilters(c, filters));
    const ordered = orderChallenges(pool, now);
    const names = [...CHALLENGE_CATEGORIES.map((c) => c.name), ...new Set(pool.map((c) => c.category))].filter((n, i, all) => all.indexOf(n) === i);
    return names
      .filter((name) => !filters.categories.length || filters.categories.includes(name))
      .map((name) => {
        const category = CHALLENGE_CATEGORIES.find((c) => c.name === name);
        const items = ordered.filter((c) => c.category === name);
        if (filters.past) items.reverse();
        return { name, items, launched: category ? category.launched : true, locked: category ? !canOpenChallengeCategory(name, isTrainer) : false };
      })
      .filter((g) => g.items.length > 0 || !g.launched);
  }, [challenges, filters, isTrainer, now]);
  const total = groups.reduce((sum, g) => sum + g.items.length, 0);

  const openChallenge = (id) => router.push(`/challenges/${id}`);

  return (
    <div className="flex min-h-screen flex-1 flex-col bg-background">
      <TopBar />
      <main className="mx-auto w-full max-w-md flex-1 pb-28 lg:max-w-3xl">
        <div className="px-4 pt-6">
          <button type="button" onClick={() => router.push("/challenges")} className="-ml-1 min-h-11 px-1 text-meta font-semibold text-muted">
            ← Challenges
          </button>
          <h1 className="mt-1 text-display text-foreground">All Challenges</h1>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 px-4 lg:grid-cols-4" data-testid="browse-filters">
          <Select label="Category" value={filters.categories} options={CATEGORY_OPTIONS} onChange={(v) => update({ categories: v })} testId="filter-category" />
          <Select label="Type" value={filters.type} options={TYPE_FILTERS} onChange={(v) => update({ type: v })} testId="filter-type" />
          <Select label="Length" value={filters.length} options={LENGTH_FILTERS} onChange={(v) => update({ length: v })} testId="filter-length" />
          <Select
            label="Status"
            value={status}
            options={JOINED_FILTERS}
            onChange={setStatus}
            testId="filter-status"
            extra={filters.past ? { key: "past", label: "Ended" } : null}
          />
        </div>

        <div className="mt-4 flex items-center justify-between px-4">
          <p className="text-meta text-muted-2" data-testid="browse-total">
            {total} {total === 1 ? "challenge" : "challenges"}
          </p>
          <button
            type="button"
            disabled={!active}
            onClick={() => update({ categories: [], type: [], length: [], joined: null, past: false })}
            className="min-h-11 rounded-xl border border-border-subtle px-3 text-meta font-semibold text-rival-red disabled:text-muted-3"
            data-testid="clear-filters"
          >
            Clear filters
          </button>
        </div>

        <div className="space-y-6 px-4">
          {groups.map((g) => (
            <section key={g.name} data-testid={`browse-group-${g.name}`}>
              <h2 className="flex items-center gap-2 text-subheading text-foreground">
                <CategoryIcon category={g.name} size={18} className="text-rival-red" />
                <span>
                  {g.name}
                  {!g.locked && ` (${g.items.length})`}
                </span>
                {!g.launched && <ComingSoonBadge />}
              </h2>
              {g.locked ? (
                <p className="mt-2 rounded-2xl border border-dashed border-border-subtle px-4 py-4 text-center text-meta text-muted-2">
                  {g.name} challenges are on the way. Check back soon.
                </p>
              ) : g.items.length === 0 ? (
                <p className="mt-2 text-meta text-muted-2">Nothing here yet.</p>
              ) : (
                <>
                  <ul className="mt-2 space-y-2">
                    {(expanded[g.name] ? g.items : g.items.slice(0, SECTION_SIZE)).map((c) => (
                      <ResultRow key={c.id} c={c} onOpen={openChallenge} />
                    ))}
                  </ul>
                  {g.items.length > SECTION_SIZE && (
                    <button
                      type="button"
                      aria-expanded={Boolean(expanded[g.name])}
                      onClick={() => setExpanded((e) => ({ ...e, [g.name]: !e[g.name] }))}
                      className="mt-2 flex min-h-11 w-full items-center justify-center gap-1.5 rounded-2xl border border-border-subtle bg-surface text-meta font-semibold text-rival-red"
                      data-testid={`browse-more-${g.name}`}
                    >
                      {expanded[g.name] ? "Show less" : `Show ${g.items.length - SECTION_SIZE} more`}
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" className={expanded[g.name] ? "rotate-180" : ""} aria-hidden>
                        <path d="m6 9 6 6 6-6" />
                      </svg>
                    </button>
                  )}
                </>
              )}
            </section>
          ))}
          {groups.length === 0 && (
            <p className="rounded-2xl border border-dashed border-border-subtle px-4 py-8 text-center text-meta text-muted-2">No challenges match. Try fewer filters.</p>
          )}
        </div>
      </main>
      <BottomNav wide />
    </div>
  );
}
