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

function Chip({ on, onClick, children, testId }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      data-testid={testId}
      className={`shrink-0 rounded-full border px-3.5 py-1.5 text-meta font-semibold transition ${
        on ? "border-rival-red bg-rival-red/15 text-rival-red" : "border-border-subtle bg-surface text-foreground-secondary"
      }`}
    >
      {children}
    </button>
  );
}

function FilterRow({ label, children }) {
  return (
    <div className="mt-3">
      <p className="px-4 text-label uppercase text-muted-2">{label}</p>
      <div className="mt-1.5 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">{children}</div>
    </div>
  );
}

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

// The full challenge menu (/challenges/browse): filters (category, type, length, joined), a search
// bar, and results grouped by category with counts. Categories that haven't launched still show,
// with their Coming Soon badge (trainer/admin accounts see their challenges). The filters live in
// the URL, so "See all" links open it filtered and Back returns to the same view.
export default function ChallengeBrowser({ initial }) {
  const router = useRouter();
  const { challenges } = useChallenges();
  const { user } = useAuth();
  const isTrainer = Boolean(user?.isTrainer);
  const [filters, setFilters] = useState(initial);
  const [now] = useState(() => Date.now());

  const update = (patch) => {
    const next = { ...filters, ...patch };
    setFilters(next);
    router.replace(browseUrl(next), { scroll: false });
  };
  const toggle = (field, key) => update({ [field]: filters[field].includes(key) ? filters[field].filter((x) => x !== key) : [...filters[field], key] });
  const active = filters.categories.length + filters.type.length + filters.length.length + (filters.joined ? 1 : 0) + (filters.past ? 1 : 0) > 0 || filters.q.trim() !== "";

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
      .filter((g) => g.items.length > 0 || (!g.launched && !filters.q.trim()));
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
          <label className="mt-4 flex min-h-12 items-center gap-3 rounded-2xl border border-border-subtle bg-surface px-4">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="shrink-0 text-muted-2" aria-hidden>
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
            <input
              type="search"
              value={filters.q}
              onChange={(e) => update({ q: e.target.value })}
              placeholder="Search challenges"
              aria-label="Search challenges"
              className="min-w-0 flex-1 bg-transparent py-3 text-body text-foreground placeholder:text-muted-3 focus:outline-none"
            />
          </label>
        </div>

        <FilterRow label="Category">
          {CATEGORY_FILTERS.map((name) => (
            <Chip key={name} on={filters.categories.includes(name)} onClick={() => toggle("categories", name)} testId={`filter-category-${name}`}>
              {name}
            </Chip>
          ))}
        </FilterRow>
        <FilterRow label="Type">
          {TYPE_FILTERS.map((t) => (
            <Chip key={t.key} on={filters.type.includes(t.key)} onClick={() => toggle("type", t.key)} testId={`filter-type-${t.key}`}>
              {t.label}
            </Chip>
          ))}
        </FilterRow>
        <FilterRow label="Length">
          {LENGTH_FILTERS.map((t) => (
            <Chip key={t.key} on={filters.length.includes(t.key)} onClick={() => toggle("length", t.key)} testId={`filter-length-${t.key}`}>
              {t.label}
            </Chip>
          ))}
        </FilterRow>
        <FilterRow label="Show">
          {JOINED_FILTERS.map((t) => (
            <Chip key={t.key} on={filters.joined === t.key} onClick={() => update({ joined: filters.joined === t.key ? null : t.key })} testId={`filter-joined-${t.key}`}>
              {t.label}
            </Chip>
          ))}
          <Chip on={filters.past} onClick={() => update({ past: !filters.past })} testId="filter-past">
            Ended
          </Chip>
        </FilterRow>

        <div className="mt-4 flex items-center justify-between px-4">
          <p className="text-meta text-muted-2" data-testid="browse-total">
            {total} {total === 1 ? "challenge" : "challenges"}
          </p>
          {active && (
            <button type="button" onClick={() => update({ categories: [], type: [], length: [], joined: null, past: false, q: "" })} className="min-h-11 px-1 text-meta font-semibold text-rival-red">
              Clear filters
            </button>
          )}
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
                <ul className="mt-2 space-y-2">
                  {g.items.map((c) => (
                    <ResultRow key={c.id} c={c} onOpen={openChallenge} />
                  ))}
                </ul>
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
