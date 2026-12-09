"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import TopBar from "@/app/components/TopBar";
import BottomNav from "@/app/components/BottomNav";
import CardCarousel from "@/app/components/CardCarousel";
import { useChallenges } from "@/app/lib/ChallengesContext";
import { useAuth } from "@/app/lib/AuthContext";
import { CHALLENGE_CATEGORIES } from "@/app/lib/mockData";
import CategoryIcon from "@/app/components/CategoryIcon";
import ChallengeJoinButton from "@/app/components/ChallengeJoinButton";
import ChallengesIntroCard from "@/app/components/ChallengesIntroCard";
import OverallRankings from "@/app/components/OverallRankings";
import { formatMilesProgress } from "@/app/lib/runningGoals";

// Single-session "do it once and log it" challenges — everything else (weekly or monthly
// accumulation toward a distance/volume number, same progress-bar/leaderboard mechanic either
// way) is a Monthly challenge regardless of its actual 1-week/1-month `duration` field. The
// HYROX combos are matched by id prefix since there are 17 of them; the rest are one-offs
// named explicitly since there's exactly one per category today.
const DAILY_CHALLENGE_IDS = new Set([
  "c3", // Iron Grip
  "hyrox-simulation",
  "oly-new-snatch-pr",
  "deka-fit-finisher",
  "public-safety-foundation-finisher",
]);

function getCadence(challenge) {
  if (challenge.kind === "running-goal") return challenge.period; // "weekly" | "monthly"
  if (DAILY_CHALLENGE_IDS.has(challenge.id) || challenge.id.startsWith("hyrox-combo-")) return "daily";
  return "monthly";
}

function ChevronIcon({ open }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      className={`shrink-0 transition-transform ${open ? "rotate-180" : ""}`}
    >
      <path d="m6 9 6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// "Aug 1, 2026" + "Aug 31, 2026" -> "Aug 1 – Aug 31, 2026"; different years keep both in full.
function formatDateRange(startDate, endDate) {
  const [startMonthDay, startYear] = startDate.split(", ");
  const [endMonthDay, endYear] = endDate.split(", ");
  if (startYear === endYear) return `${startMonthDay} – ${endMonthDay}, ${endYear}`;
  return `${startDate} – ${endDate}`;
}

// Garmin-style "select a category" dropdown — same trigger/menu/outside-click pattern as
// LevelSelector and FocusSelector in LevelFocusSelectors.js, sized full-width for the top of
// the Challenges page instead of an inline chip.
function CategoryDropdown({ categories, counts, selected, onSelect }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return;
    const handleOutsideClick = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="flex min-h-14 w-full items-center justify-between rounded-2xl border border-border-subtle bg-surface px-5 py-4 text-left"
      >
        <span className="flex min-w-0 items-center gap-2">
          <CategoryIcon category={selected} size={20} className="text-rival-red" />
          <span className="truncate text-subheading text-foreground">{selected}</span>
          <span className="shrink-0 text-meta text-muted-2">{counts[selected] ?? 0}</span>
        </span>
        <ChevronIcon open={open} />
      </button>

      {open && (
        <div
          role="listbox"
          className="absolute left-0 right-0 top-full z-20 mt-1 max-h-80 overflow-y-auto rounded-2xl border border-border-subtle bg-surface-raised shadow-lg"
        >
          {categories.map((category) => (
            <button
              key={category}
              role="option"
              aria-selected={category === selected}
              onClick={() => {
                setOpen(false);
                onSelect(category);
              }}
              className={`flex min-h-12 w-full items-center justify-between px-5 py-3 text-left text-body font-medium transition ${
                category === selected ? "bg-rival-red/15 text-rival-red" : "text-foreground-secondary hover:bg-black/40"
              }`}
            >
              <span className="flex items-center gap-2">
                <CategoryIcon category={category} size={18} />
                {category}
              </span>
              <span className="text-meta text-muted-2">{counts[category] ?? 0}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// One card in a horizontal challenge row. Deliberately minimal — icon banner, title, a one-line
// summary, dates + joined count, and the action button. Everything else (full description,
// rules, how to submit, prize, posted date) lives on the detail page.
function ChallengeCard({ challenge, onOpen }) {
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
      <div className={`relative flex h-28 items-center justify-center bg-gradient-to-br ${challenge.accent}`}>
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white/15 text-white backdrop-blur-sm">
          <CategoryIcon category={challenge.category} size={28} />
        </span>
        <span className="absolute right-3 top-3 rounded-full bg-black/35 px-2.5 py-1 text-label text-white backdrop-blur-sm">
          {challenge.duration}
        </span>
      </div>

      <div className="flex flex-1 flex-col p-5">
        <p className="truncate text-subheading text-foreground">{challenge.title}</p>
        <p className="mt-1.5 line-clamp-2 text-body text-muted">{challenge.summary}</p>
        <p className="mt-3 text-meta text-muted-2">
          {challenge.kind === "running-goal" ? challenge.dateRange : formatDateRange(challenge.startDate, challenge.endDate)} ·{" "}
          {challenge.participants.toLocaleString()} joined
        </p>
        {challenge.kind === "running-goal" && challenge.joined && !challenge.disqualified && (
          <div className="mt-3">
            <div className="flex items-center justify-between text-meta">
              <span className="font-semibold text-foreground">
                {formatMilesProgress(challenge.myResult?.score, challenge.goalMiles)}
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
          <ChallengeJoinButton challenge={challenge} className="w-full" />
        </div>
      </div>
    </div>
  );
}

// One cadence row — "Daily Challenges" or "Monthly Challenges" — either a swipeable card row
// or a "Coming soon" placeholder when this category has nothing in that bucket yet.
function ChallengeRow({ title, items, onOpen }) {
  return (
    <section className="mt-10">
      <div className="flex items-baseline justify-between px-4">
        <h2 className="text-heading text-foreground">{title}</h2>
        <span className="text-meta text-muted-2">
          {items.length} {items.length === 1 ? "challenge" : "challenges"}
        </span>
      </div>
      <div className="mt-4">
        {items.length > 0 ? (
          <CardCarousel label={title}>
            {items.map((challenge) => (
              <ChallengeCard key={challenge.id} challenge={challenge} onOpen={onOpen} />
            ))}
          </CardCarousel>
        ) : (
          <div className="mx-4 flex h-32 items-center justify-center rounded-3xl border border-dashed border-border-subtle text-meta text-muted-2">
            Coming soon
          </div>
        )}
      </div>
    </section>
  );
}

export default function ChallengesScreen() {
  const router = useRouter();
  const { challenges, points } = useChallenges();
  const { user } = useAuth();

  const categoriesWithItems = CHALLENGE_CATEGORIES.filter((category) =>
    challenges.some((c) => c.category === category)
  );
  const [selectedCategory, setSelectedCategory] = useState(categoriesWithItems[0] ?? CHALLENGE_CATEGORIES[0]);

  // Running shows one card per mileage goal (runningGoals.js): this week's / month's while the
  // member is in it or can still join it (the grace period), otherwise next week's / month's, so
  // Join signs up for the one starting next Monday / the 1st. The old seeded Running challenges in
  // mockData.js stay for athlete profiles but aren't listed, and neither are past goals (their
  // results open from the member's profile badges).
  const listed = challenges.filter((c) => {
    if (c.category !== "Running") return true;
    if (c.kind !== "running-goal" || c.ended) return false;
    const current = !c.upcoming && c.open;
    if (current) return c.joined || c.joinable;
    // Next period: only once this period's card for the same goal is no longer shown.
    const now = challenges.find(
      (o) => o.kind === "running-goal" && o.period === c.period && o.goalMiles === c.goalMiles && !o.upcoming && o.open
    );
    return !now || !(now.joined || now.joinable);
  });
  const counts = Object.fromEntries(
    categoriesWithItems.map((category) => [category, listed.filter((c) => c.category === category).length])
  );
  const items = listed.filter((c) => c.category === selectedCategory);
  const dailyItems = items.filter((c) => getCadence(c) === "daily");
  const weeklyItems = items.filter((c) => getCadence(c) === "weekly");
  const monthlyItems = items.filter((c) => getCadence(c) === "monthly");
  const isRunning = selectedCategory === "Running";

  const openChallenge = (id) => router.push(`/challenges/${id}`);

  return (
    <div className="flex min-h-screen flex-1 flex-col bg-background">
      <TopBar />

      {/* Phone-width column everywhere except desktop (lg+), where the page widens so the "How
          Challenges Work" steps can sit side by side and more cards fit in each row. */}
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
        </div>

        <div className="px-4 pt-6 empty:hidden">
          <ChallengesIntroCard />
        </div>

        <div className="px-4 pt-8 lg:max-w-md">
          <CategoryDropdown
            categories={categoriesWithItems}
            counts={counts}
            selected={selectedCategory}
            onSelect={setSelectedCategory}
          />
        </div>

        {isRunning ? (
          <>
            <ChallengeRow title="Weekly Challenges" items={weeklyItems} onOpen={openChallenge} />
            <ChallengeRow title="Monthly Challenges" items={monthlyItems} onOpen={openChallenge} />
          </>
        ) : (
          <>
            <ChallengeRow title="Daily Challenges" items={dailyItems} onOpen={openChallenge} />
            <ChallengeRow
              title="Monthly Challenges"
              items={monthlyItems}
              onOpen={openChallenge}
            />
          </>
        )}

        <OverallRankings />
      </main>

      <BottomNav wide />
    </div>
  );
}
