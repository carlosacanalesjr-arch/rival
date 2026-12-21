"use client";

import AdminPreviewBadge from "@/app/components/AdminPreviewBadge";
import { useState } from "react";
import { useRouter } from "next/navigation";
import TopBar from "@/app/components/TopBar";
import BottomNav from "@/app/components/BottomNav";
import { useChallenges } from "@/app/lib/ChallengesContext";
import { useAuth } from "@/app/lib/AuthContext";
import { CHALLENGE_CATEGORIES, canOpenChallenge, canOpenChallengeCategory } from "@/app/lib/challengeCategories";
import CategoryIcon from "@/app/components/CategoryIcon";
import ChallengeJoinButton from "@/app/components/ChallengeJoinButton";
import ChallengesIntroCard from "@/app/components/ChallengesIntroCard";
import OverallRankings from "@/app/components/OverallRankings";
import { HomeChallengeCard } from "@/app/components/ChallengeCards";
import { formatGoalProgress } from "@/app/lib/runningGoals";
import { isTrainingChallenge } from "@/app/lib/strengthChallenges";
import ChallengeListRow, { ComingSoonBadge } from "@/app/components/ChallengeListRow";
import {
  CATEGORY_FILTERS,
  CATEGORY_GROUPS,
  SECTION_SIZE,
  categorySlug,
  categoryUrl,
  groupOf,
  isListed,
  isPast,
  memberHiddenReason,
  orderChallenges,
  pinRank,
} from "@/app/lib/challengeLayout";

// "Aug 1, 2026" + "Aug 31, 2026" -> "Aug 1 – Aug 31, 2026"; different years keep both in full.
export function formatDateRange(startDate, endDate) {
  const [startMonthDay, startYear] = startDate.split(", ");
  const [endMonthDay, endYear] = endDate.split(", ");
  if (startYear === endYear) return `${startMonthDay} – ${endMonthDay}, ${endYear}`;
  return `${startDate} – ${endDate}`;
}

// One card in a horizontal challenge row. Deliberately minimal — icon banner, title, a one-line
// summary, dates + joined count, and the action button. Everything else (full description,
// rules, how to submit, prize, posted date) lives on the detail page.
// Also the member-card preview in Admin > Challenges (`preview`: no Join button action).
export function ChallengeCard({ challenge, onOpen, preview = false, className = "w-72 shrink-0" }) {
  return (
    <div
      role="link"
      tabIndex={0}
      onClick={() => onOpen(challenge.id)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen(challenge.id);
        }
      }}
      className={`flex cursor-pointer flex-col overflow-hidden rounded-3xl border border-border-subtle bg-surface ${className}`}
    >
      <div className={`relative flex h-28 items-center justify-center overflow-hidden bg-gradient-to-br ${challenge.accent}`}>
        {challenge.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- admin-uploaded image in the challenge-images bucket
          <img src={challenge.imageUrl} alt="" className="absolute inset-0 h-full w-full object-cover" />
        ) : (
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white/15 text-white backdrop-blur-sm">
            <CategoryIcon category={challenge.category} size={28} />
          </span>
        )}
        {challenge.paused ? (
          <span className="absolute left-3 top-3 rounded-full bg-amber-500/90 px-2.5 py-1 text-label text-black">Paused</span>
        ) : (
          !preview &&
          pinRank(challenge) >= 0 && <span className="absolute left-3 top-3 rounded-full bg-black/35 px-2.5 py-1 text-label text-white backdrop-blur-sm">Featured</span>
        )}
        <span className="absolute right-3 top-3 rounded-full bg-black/35 px-2.5 py-1 text-label text-white backdrop-blur-sm">
          {challenge.duration}
        </span>
        {!preview && memberHiddenReason(challenge) && (
          <span className="absolute bottom-3 left-3">
            <AdminPreviewBadge detail={memberHiddenReason(challenge)} className="bg-black/60" />
          </span>
        )}
      </div>

      <div className="flex flex-1 flex-col p-5">
        <p className="truncate text-subheading text-foreground">{challenge.title}</p>
        <p className="mt-1.5 line-clamp-2 text-body text-muted">{challenge.summary}</p>
        <p className="mt-3 text-meta text-muted-2">
          {challenge.rolling
            ? "Starts the day you join"
            : challenge.kind === "running-goal" || challenge.custom
              ? challenge.dateRange
              : formatDateRange(challenge.startDate, challenge.endDate)} ·{" "}
          {challenge.participants.toLocaleString()} joined
        </p>
        {isTrainingChallenge(challenge) && (
          <p className="mt-2 text-label uppercase text-sky-300">Personal · no points</p>
        )}
        {isTrainingChallenge(challenge) && challenge.joined && (
          <div className="mt-3">
            <div className="flex items-center justify-between text-meta">
              <span className="font-semibold text-foreground">{challenge.trainingProgress.label}</span>
              {challenge.completed && <span className="font-semibold text-emerald-400">Done 🏅</span>}
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-surface-raised">
              <div
                className={`h-full rounded-full ${challenge.completed ? "bg-emerald-500" : "bg-rival-red"}`}
                style={{ width: `${challenge.progress}%` }}
              />
            </div>
          </div>
        )}
        {challenge.kind === "running-goal" && challenge.joined && !challenge.disqualified && (
          <div className="mt-3">
            <div className="flex items-center justify-between text-meta">
              <span className="font-semibold text-foreground">
                {formatGoalProgress(challenge.sport, challenge.myResult?.score, challenge.goalAmount)}
              </span>
              {challenge.completed && <span className="font-semibold text-emerald-400">Goal reached 🏅</span>}
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-surface-raised">
              <div
                className={`h-full rounded-full ${challenge.completed ? "bg-emerald-500" : "bg-rival-red"}`}
                style={{ width: `${challenge.progress}%` }}
              />
            </div>
          </div>
        )}
        <div className="mt-auto pt-5">
          {preview ? (
            <span className="btn btn-primary pointer-events-none w-full">
              {challenge.upcoming ? `Join · Starts ${challenge.startLabel}` : "Join Challenge"}
            </span>
          ) : (
            <ChallengeJoinButton challenge={challenge} className="w-full" />
          )}
        </div>
      </div>
    </div>
  );
}

// One section of the Challenges page: a heading that opens the category's page (its challenges as
// full cards, grouped), the first SECTION_SIZE challenges as compact rows, and "See all".
function ListSection({ name, title, items, launched = true, locked = false, progress = false, onOpen, testId }) {
  const router = useRouter();
  const url = categoryUrl(name);
  const shown = items.slice(0, SECTION_SIZE);
  return (
    <section className="mt-8 px-4" data-testid={testId}>
      <button
        type="button"
        onClick={() => router.push(url)}
        className="flex min-h-11 w-full items-center gap-2 text-left"
        data-testid={`open-${testId}`}
      >
        {name !== "mine" && name !== "past" && <CategoryIcon category={name} size={18} className="shrink-0 text-rival-red" />}
        <h2 className="min-w-0 truncate text-subheading text-foreground">
          {title}
          {!locked && ` (${items.length})`}
        </h2>
        {!launched && <ComingSoonBadge />}
        {!launched && <AdminPreviewBadge />}
        {!locked && (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" className="ml-auto shrink-0 text-muted-2" aria-hidden>
            <path d="m9 6 6 6-6 6" />
          </svg>
        )}
      </button>
      {locked ? (
        <p className="mt-2 rounded-2xl border border-dashed border-border-subtle px-4 py-4 text-center text-meta text-muted-2">
          {title} challenges are on the way. Check back soon.
        </p>
      ) : shown.length === 0 ? (
        <p className="mt-2 rounded-2xl border border-dashed border-border-subtle px-4 py-4 text-center text-meta text-muted-2">
          No {title} challenges right now. Check back soon.
        </p>
      ) : (
        <>
          <ul className="mt-2 space-y-2">
            {shown.map((c) => (
              <ChallengeListRow key={c.id} c={c} onOpen={onOpen} progress={progress} />
            ))}
          </ul>
          {items.length > SECTION_SIZE && (
            <button
              type="button"
              onClick={() => router.push(url)}
              className="mt-2 flex min-h-11 w-full items-center justify-center gap-1 rounded-2xl border border-border-subtle bg-surface text-meta font-semibold text-rival-red"
              data-testid={`see-all-${testId}`}
            >
              See all {items.length} ›
            </button>
          )}
        </>
      )}
    </section>
  );
}

// What the Challenges page and a category's page list. `mine`, `past`, and per category: its
// challenges, whether it has launched, and whether this account can open it.
export function useChallengeLists() {
  const { challenges } = useChallenges();
  const { user } = useAuth();
  const isTrainer = Boolean(user?.isTrainer);
  const [now] = useState(() => Date.now());
  const visible = challenges.filter((c) => canOpenChallenge(c, isTrainer));
  const listed = orderChallenges(visible.filter(isListed), now);
  // The four categories, plus any other with challenges this account can see (trainer accounts).
  const names = [...CATEGORY_FILTERS, ...new Set(listed.map((c) => c.category))].filter((n, i, all) => all.indexOf(n) === i);
  const categories = names.map((name) => {
    const category = CHALLENGE_CATEGORIES.find((c) => c.name === name);
    return {
      name,
      items: listed.filter((c) => c.category === name),
      launched: category ? category.launched : true,
      locked: category ? !canOpenChallengeCategory(name, isTrainer) : false,
    };
  });
  return {
    mine: listed.filter((c) => c.joined),
    past: orderChallenges(visible.filter(isPast), now).reverse(),
    categories,
  };
}

// The Challenges page: My Challenges (hidden if none), then each category (Running, HYROX, DEKA,
// Strength) as a heading with a count and its first challenges as compact rows. Tapping a heading
// or "See all" opens the category's page with full cards; tapping a challenge opens it. Pinned
// challenges (Admin > Challenges) come first in their category.
export default function ChallengesScreen() {
  const router = useRouter();
  const { points, judgingCount } = useChallenges();
  const { user } = useAuth();
  const { mine, past, categories } = useChallengeLists();
  const openChallenge = (id) => router.push(`/challenges/${id}`);

  return (
    <div className="flex min-h-screen flex-1 flex-col bg-background">
      <TopBar />

      {/* Phone-width column everywhere except desktop (lg+), where the page widens so the "How
          Challenges Work" steps can sit side by side. */}
      <main className="mx-auto w-full max-w-md flex-1 pb-28 lg:max-w-3xl">
        <div className="px-4 pt-8">
          <div className="flex items-center justify-between gap-3">
            <h1 className="text-display text-foreground">Challenges</h1>
            {user && (
              <span
                className="flex items-center gap-1.5 rounded-full bg-rival-red/10 px-3.5 py-1.5 text-meta font-semibold text-rival-red"
                aria-label={`${points} points`}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M8 21h8M12 17v4M7 4h10v4a5 5 0 0 1-10 0V4ZM7 6H4a3 3 0 0 0 3 3M17 6h3a3 3 0 0 1-3 3" />
                </svg>
                {points.toLocaleString()} pts
              </span>
            )}
          </div>
          <p className="mt-2 text-body text-muted">Join a challenge and climb the leaderboard.</p>
          {judgingCount > 0 && (
            // Disputes this member was picked to judge (app/judging).
            <button
              onClick={() => router.push("/judging")}
              className="mt-4 flex w-full items-center justify-between gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-left"
            >
              <span className="text-meta font-semibold text-amber-400">
                You&apos;ve been picked to judge {judgingCount === 1 ? "a disputed result" : `${judgingCount} disputed results`}.
              </span>
              <span className="shrink-0 text-meta font-bold text-foreground">Judge</span>
            </button>
          )}
        </div>

        <div className="px-4 pt-6 empty:hidden">
          <ChallengesIntroCard />
        </div>

        {mine.length > 0 && <ListSection name="mine" title="My Challenges" items={mine} progress onOpen={openChallenge} testId="section-mine" />}
        {categories.map((cat) => (
          <ListSection key={cat.name} {...cat} title={cat.name} onOpen={openChallenge} testId={`category-${categorySlug(cat.name)}`} />
        ))}
        {past.length > 0 && <ListSection name="past" title="Past Challenges" items={past} onOpen={openChallenge} testId="section-past" />}

        <div className="mt-4">
          <OverallRankings />
        </div>
      </main>

      <BottomNav wide />
    </div>
  );
}

// A category's page (/challenges/category/<slug>): its challenges as full cards, grouped under
// Weekly, Monthly, Max reps, For time and Personal (100-day); empty groups are left out. "mine" and
// "past" list My Challenges / Past Challenges the same way, without groups.
export function ChallengeCategoryScreen({ slug }) {
  const router = useRouter();
  const { mine, past, categories } = useChallengeLists();
  const { loaded } = useChallenges();
  const openChallenge = (id) => router.push(`/challenges/${id}`);

  const cat =
    slug === "mine"
      ? { name: "mine", title: "My Challenges", items: mine, launched: true, locked: false, flat: true }
      : slug === "past"
        ? { name: "past", title: "Past Challenges", items: past, launched: true, locked: false, flat: true }
        : (() => {
            const found = categories.find((c) => categorySlug(c.name) === slug);
            return found ? { ...found, title: found.name } : null;
          })();
  const groups = !cat
    ? []
    : cat.flat
      ? [{ key: "all", title: null, items: cat.items }]
      : CATEGORY_GROUPS.map((g) => ({ ...g, items: cat.items.filter((c) => groupOf(c) === g.key) })).filter((g) => g.items.length > 0);

  return (
    <div className="flex min-h-screen flex-1 flex-col bg-background">
      <TopBar />
      <main className="mx-auto w-full max-w-md flex-1 pb-28 lg:max-w-3xl">
        <div className="px-4 pt-6">
          <button type="button" onClick={() => router.push("/challenges")} className="-ml-1 min-h-11 px-1 text-meta font-semibold text-muted">
            ← Challenges
          </button>
          {cat ? (
            <h1 className="mt-1 flex items-center gap-2.5 text-display text-foreground" data-testid="category-title">
              {!cat.flat && <CategoryIcon category={cat.name} size={26} className="shrink-0 text-rival-red" />}
              <span className="min-w-0">
                {cat.title}
                {!cat.locked && <span className="ml-2 text-heading font-normal text-muted-2">{cat.items.length}</span>}
              </span>
              {!cat.launched && <ComingSoonBadge />}
              {!cat.launched && <AdminPreviewBadge />}
            </h1>
          ) : (
            <h1 className="mt-1 text-display text-foreground">{loaded ? "Category not found" : "Loading…"}</h1>
          )}
        </div>

        {cat?.locked ? (
          <p className="mx-4 mt-6 rounded-2xl border border-dashed border-border-subtle px-4 py-6 text-center text-meta text-muted-2">
            {cat.title} challenges are on the way. Check back soon.
          </p>
        ) : cat && groups.length === 0 ? (
          <p className="mx-4 mt-6 rounded-2xl border border-dashed border-border-subtle px-4 py-6 text-center text-meta text-muted-2">
            No {cat.title} challenges right now. Check back soon.
          </p>
        ) : (
          groups.map((g) => (
            <section key={g.key} className="mt-6 px-4" data-testid={`group-${g.key}`}>
              {g.title && (
                <h2 className="text-label uppercase text-muted-2">
                  {g.title} <span className="font-normal">· {g.items.length}</span>
                </h2>
              )}
              <div className="mt-3 grid gap-4 lg:grid-cols-2">
                {g.items.map((c) =>
                  cat.name === "mine" ? (
                    <HomeChallengeCard key={c.id} c={c} showProgress className="w-full" />
                  ) : (
                    <ChallengeCard key={c.id} challenge={c} onOpen={openChallenge} className="w-full" />
                  )
                )}
              </div>
            </section>
          ))
        )}
      </main>
      <BottomNav wide />
    </div>
  );
}
