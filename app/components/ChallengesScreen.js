"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import TopBar from "@/app/components/TopBar";
import BottomNav from "@/app/components/BottomNav";
import CardCarousel from "@/app/components/CardCarousel";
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
import { CATEGORY_FILTERS, CATEGORY_GROUPS, groupOf, isListed, isPast, orderChallenges, pinRank } from "@/app/lib/challengeLayout";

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
export function ChallengeCard({ challenge, onOpen, preview = false }) {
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
      className="flex w-72 shrink-0 cursor-pointer flex-col overflow-hidden rounded-3xl border border-border-subtle bg-surface"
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

function ComingSoonBadge() {
  return <span className="shrink-0 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-400">Coming Soon</span>;
}

// When a challenge runs, in one short line.
function whenText(c) {
  if (c.rolling) return "Starts when you join";
  if (c.kind === "running-goal" || c.custom) return c.dateRange;
  if (c.startDate && c.endDate) return formatDateRange(c.startDate, c.endDate);
  return c.duration || "";
}

// One challenge inside an opened category: name, dates, and Join / Joined.
function ChallengeRow({ c, onOpen }) {
  return (
    <li>
      <div
        role="link"
        tabIndex={0}
        onClick={() => onOpen(c.id)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onOpen(c.id);
          }
        }}
        className="flex cursor-pointer items-center gap-3 rounded-2xl border border-border-subtle bg-surface px-3.5 py-3"
        data-testid="category-challenge"
      >
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            {pinRank(c) >= 0 && (
              <span className="shrink-0 text-rival-red" aria-label="Featured" title="Featured">
                📌
              </span>
            )}
            <span className="truncate text-body font-semibold text-foreground">{c.title}</span>
          </span>
          <span className="mt-0.5 block truncate text-meta text-muted-2">{whenText(c)}</span>
        </span>
        {c.joined ? (
          <span className="shrink-0 rounded-full bg-emerald-500/15 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-emerald-400">Joined</span>
        ) : (
          <ChallengeJoinButton challenge={c} size="sm" compact className="shrink-0 !w-auto px-4" />
        )}
      </div>
    </li>
  );
}

// One category: a row with the name, Coming Soon badge, count and an arrow. Opened, it lists its
// challenges under small headings (Weekly, Monthly, Max reps, For time, Personal); empty headings
// are left out.
function CategoryRow({ name, items, launched, locked, open, onToggle, onOpen }) {
  const groups = CATEGORY_GROUPS.map((g) => ({ ...g, items: items.filter((c) => groupOf(c) === g.key) })).filter((g) => g.items.length > 0);
  const panelId = `category-panel-${name.replace(/\W+/g, "-")}`;
  return (
    <section className="rounded-3xl border border-border-subtle bg-surface" data-testid={`category-${name}`}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={panelId}
        className="flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left"
        data-testid={`category-toggle-${name}`}
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rival-red/10 text-rival-red">
          <CategoryIcon category={name} size={18} />
        </span>
        <span className="min-w-0 flex-1 truncate text-subheading text-foreground">{name}</span>
        {!launched && <ComingSoonBadge />}
        {!locked && <span className="shrink-0 rounded-full bg-surface-raised px-2 py-0.5 text-meta font-semibold text-muted">{items.length}</span>}
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          className={`shrink-0 text-muted-2 transition-transform ${open ? "rotate-180" : ""}`}
          aria-hidden
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {open && (
        <div id={panelId} className="border-t border-border-subtle px-3 pb-4 pt-1">
          {locked ? (
            <p className="px-1 pt-3 text-center text-meta text-muted-2">{name} challenges are on the way. Check back soon.</p>
          ) : groups.length === 0 ? (
            <p className="px-1 pt-3 text-center text-meta text-muted-2">No {name} challenges right now. Check back soon.</p>
          ) : (
            groups.map((g) => (
              <div key={g.key} className="mt-3" data-testid={`group-${g.key}`}>
                <h3 className="px-1 text-label uppercase text-muted-2">
                  {g.title} <span className="font-normal">· {g.items.length}</span>
                </h3>
                <ul className="mt-1.5 space-y-2">
                  {g.items.map((c) => (
                    <ChallengeRow key={c.id} c={c} onOpen={onOpen} />
                  ))}
                </ul>
              </div>
            ))
          )}
        </div>
      )}
    </section>
  );
}

// My Challenges: the joined ones as cards with progress, in a swipeable row.
function MyChallenges({ items }) {
  return (
    <section className="mt-8" data-testid="section-mine">
      <h2 className="px-4 text-heading text-foreground">
        My Challenges
        <span className="ml-2 text-meta font-normal text-muted-2">{items.length}</span>
      </h2>
      <div className="mt-4">
        <CardCarousel label="My Challenges" dots={false}>
          {items.map((c) => (
            <HomeChallengeCard key={c.id} c={c} showProgress />
          ))}
        </CardCarousel>
      </div>
    </section>
  );
}

// The Challenges page: My Challenges (hidden if none), then one collapsible row per category
// (Running, HYROX, DEKA, Strength), all closed to start and one open at a time. Pinned challenges
// (Admin > Challenges) come first in their category.
export default function ChallengesScreen() {
  const router = useRouter();
  const { challenges, points, judgingCount } = useChallenges();
  const { user } = useAuth();
  const isTrainer = Boolean(user?.isTrainer);
  const [now] = useState(() => Date.now());
  const [openCategory, setOpenCategory] = useState(null);

  const visible = challenges.filter((c) => canOpenChallenge(c, isTrainer));
  const listed = orderChallenges(visible.filter(isListed), now);
  const mine = listed.filter((c) => c.joined);
  const past = orderChallenges(visible.filter(isPast), now).reverse();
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
  if (past.length) categories.push({ name: "Past Challenges", items: past, launched: true, locked: false, past: true });

  const openChallenge = (id) => router.push(`/challenges/${id}`);
  const toggle = (name) => setOpenCategory((cur) => (cur === name ? null : name));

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

        {mine.length > 0 && <MyChallenges items={mine} />}

        <section className="mt-8 px-4" data-testid="categories">
          <h2 className="text-heading text-foreground">Browse by category</h2>
          <div className="mt-4 space-y-3">
            {categories.map((cat) =>
              cat.past ? (
                <PastRow key={cat.name} items={cat.items} open={openCategory === cat.name} onToggle={() => toggle(cat.name)} onOpen={openChallenge} />
              ) : (
                <CategoryRow key={cat.name} {...cat} open={openCategory === cat.name} onToggle={() => toggle(cat.name)} onOpen={openChallenge} />
              )
            )}
          </div>
        </section>

        <OverallRankings />
      </main>

      <BottomNav wide />
    </div>
  );
}

// Ended challenges, newest first, in the same collapsible style (no groups).
function PastRow({ items, open, onToggle, onOpen }) {
  return (
    <section className="rounded-3xl border border-border-subtle bg-surface" data-testid="category-Past Challenges">
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left" data-testid="category-toggle-Past Challenges">
        <span className="min-w-0 flex-1 truncate text-subheading text-muted">Past Challenges</span>
        <span className="shrink-0 rounded-full bg-surface-raised px-2 py-0.5 text-meta font-semibold text-muted">{items.length}</span>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" className={`shrink-0 text-muted-2 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden>
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {open && (
        <ul className="space-y-2 border-t border-border-subtle px-3 pb-4 pt-3">
          {items.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => onOpen(c.id)}
                className="flex w-full items-center gap-3 rounded-2xl border border-border-subtle bg-surface px-3.5 py-3 text-left"
                data-testid="past-challenge"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-body font-semibold text-foreground">{c.title}</span>
                  <span className="mt-0.5 block truncate text-meta text-muted-2">
                    {c.category} · Ended {c.endDate}
                  </span>
                </span>
                {c.joined && <span className="shrink-0 text-meta font-semibold text-muted">View results</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
