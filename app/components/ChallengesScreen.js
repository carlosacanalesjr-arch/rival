"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import TopBar from "@/app/components/TopBar";
import BottomNav from "@/app/components/BottomNav";
import CardCarousel from "@/app/components/CardCarousel";
import { useChallenges } from "@/app/lib/ChallengesContext";
import { useAuth } from "@/app/lib/AuthContext";
import { CHALLENGE_CATEGORIES, canOpenChallengeCategory } from "@/app/lib/challengeCategories";
import CategoryIcon from "@/app/components/CategoryIcon";
import ChallengeJoinButton from "@/app/components/ChallengeJoinButton";
import ChallengesIntroCard from "@/app/components/ChallengesIntroCard";
import OverallRankings from "@/app/components/OverallRankings";
import { formatGoalProgress, GOAL_SPORTS } from "@/app/lib/runningGoals";
import { isTrainingChallenge } from "@/app/lib/strengthChallenges";

// Running goals say whether they're weekly or monthly. Any other challenge is Monthly unless it
// sets `cadence: "daily"` (single-session "do it once and log it" challenges).
function getCadence(challenge) {
  if (challenge.kind === "running-goal") return challenge.period; // "weekly" | "monthly"
  return challenge.cadence === "daily" ? "daily" : "monthly";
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

function ComingSoonBadge({ active = false }) {
  return (
    <span
      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
        active ? "bg-rival-red/20 text-rival-red" : "bg-amber-500/15 text-amber-400"
      }`}
    >
      Coming Soon
    </span>
  );
}

// Garmin-style "select a category" dropdown — same trigger/menu/outside-click pattern as
// LevelSelector and FocusSelector in LevelFocusSelectors.js, sized full-width for the top of
// the Challenges page instead of an inline chip. Every category in challengeCategories.js is
// listed; ones that haven't launched carry a Coming Soon badge instead of a count.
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
          <CategoryIcon category={selected.name} size={20} className="text-rival-red" />
          <span className="truncate text-subheading text-foreground">{selected.name}</span>
          {selected.launched ? (
            <span className="shrink-0 text-meta text-muted-2">{counts[selected.name] ?? 0}</span>
          ) : (
            <ComingSoonBadge />
          )}
        </span>
        <ChevronIcon open={open} />
      </button>

      {open && (
        <div
          role="listbox"
          className="absolute left-0 right-0 top-full z-20 mt-1 max-h-80 overflow-y-auto rounded-2xl border border-border-subtle bg-surface-raised shadow-lg"
        >
          {categories.map((category) => {
            const active = category.name === selected.name;
            return (
              <button
                key={category.name}
                role="option"
                aria-selected={active}
                onClick={() => {
                  setOpen(false);
                  onSelect(category.name);
                }}
                className={`flex min-h-12 w-full items-center justify-between gap-3 px-5 py-3 text-left text-body font-medium transition ${
                  active ? "bg-rival-red/15 text-rival-red" : "text-foreground-secondary hover:bg-black/40"
                }`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <CategoryIcon category={category.name} size={18} />
                  <span className="truncate">{category.name}</span>
                </span>
                {category.launched ? (
                  <span className="text-meta text-muted-2">{counts[category.name] ?? 0}</span>
                ) : (
                  <ComingSoonBadge active={active} />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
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
        {challenge.paused && (
          <span className="absolute left-3 top-3 rounded-full bg-amber-500/90 px-2.5 py-1 text-label text-black">Paused</span>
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

// What members see in a category that hasn't launched (challengeCategories.js).
function CategoryComingSoon({ category }) {
  return (
    <section className="mx-4 mt-10 flex flex-col items-center rounded-3xl border border-dashed border-border-subtle px-6 py-12 text-center">
      <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-rival-red/10 text-rival-red">
        <CategoryIcon category={category} size={28} />
      </span>
      <div className="mt-4">
        <ComingSoonBadge />
      </div>
      <p className="mt-3 text-subheading text-foreground">Challenges coming soon</p>
      <p className="mt-1.5 text-body text-muted">{category} challenges are on the way. Check back soon.</p>
    </section>
  );
}

export default function ChallengesScreen() {
  const router = useRouter();
  const { challenges, points, judgingCount } = useChallenges();
  const { user } = useAuth();
  const isTrainer = Boolean(user?.isTrainer);

  const [selectedName, setSelectedName] = useState(CHALLENGE_CATEGORIES[0].name);
  const selectedCategory =
    CHALLENGE_CATEGORIES.find((c) => c.name === selectedName) ?? CHALLENGE_CATEGORIES[0];
  // Members get the Coming Soon message in a category that hasn't launched; trainer/admin
  // accounts see its challenges with a preview banner.
  const locked = !canOpenChallengeCategory(selectedCategory.name, isTrainer);

  // Running shows next week's / month's card for every mileage goal (runningGoals.js), since
  // joining closes the moment a week/month starts and Join signs up for the one starting next
  // Monday / the 1st. This week's / month's card shows too while the member is in it.
  // The same goes for HYROX Row/SkiErg and DEKA Bike goals (runningGoals.js GOAL_SPORTS).
  // Ended challenges move to Past Challenges (for goal challenges, only the ones the member was in).
  const listed = challenges.filter((c) => {
    if (c.ended) return false;
    if (c.kind !== "running-goal") return true;
    if (c.upcoming) return true;
    return c.open && (c.joined || c.joinable);
  });
  const past = challenges.filter((c) => c.ended && (c.kind !== "running-goal" || c.joined));
  const counts = Object.fromEntries(
    CHALLENGE_CATEGORIES.map(({ name }) => [name, listed.filter((c) => c.category === name).length])
  );
  const inCategory = listed.filter((c) => c.category === selectedCategory.name);
  // Custom challenges (Admin > Challenges) get their own row, even in a category that hasn't
  // launched (publishing one is its launch).
  const customItems = inCategory.filter((c) => c.custom);
  const items = inCategory.filter((c) => !c.custom);
  const pastItems = past.filter((c) => c.category === selectedCategory.name);
  const shownPast = locked ? pastItems.filter((c) => c.custom) : pastItems;
  const dailyItems = items.filter((c) => getCadence(c) === "daily");
  const weeklyItems = items.filter((c) => getCadence(c) === "weekly");
  const monthlyItems = items.filter((c) => getCadence(c) === "monthly");
  // Goal sports in this category (Running: run; HYROX: row, ski; DEKA: bike): a weekly and a
  // monthly row for each.
  const goalSports = Object.entries(GOAL_SPORTS).filter(([, sport]) => sport.category === selectedCategory.name);
  const isStrength = selectedCategory.name === "Strength";
  const trainingItems = items.filter(isTrainingChallenge);
  const competitiveItems = items.filter((c) => !isTrainingChallenge(c));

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

        <div className="px-4 pt-8 lg:max-w-md">
          <CategoryDropdown
            categories={CHALLENGE_CATEGORIES}
            counts={counts}
            selected={selectedCategory}
            onSelect={setSelectedName}
          />
          {!selectedCategory.launched && !locked && (
            <p className="mt-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] font-bold text-amber-400">
              Trainer preview · members see {selectedCategory.name} as Coming Soon until its launch switch is on
              (app/lib/challengeCategories.js).
            </p>
          )}
        </div>

        {customItems.length > 0 && <ChallengeRow title="Featured Challenges" items={customItems} onOpen={openChallenge} />}
        {locked ? (
          customItems.length === 0 && <CategoryComingSoon category={selectedCategory.name} />
        ) : isStrength ? (
          <>
            <ChallengeRow title="Training Challenges" items={trainingItems} onOpen={openChallenge} />
            <ChallengeRow title="Competitive Challenges" items={competitiveItems} onOpen={openChallenge} />
          </>
        ) : goalSports.length > 0 ? (
          goalSports.map(([key, sport]) => {
            const prefix = goalSports.length > 1 ? `${sport.name} · ` : "";
            return (
              <div key={key}>
                <ChallengeRow title={`${prefix}Weekly Challenges`} items={weeklyItems.filter((c) => c.sport === key)} onOpen={openChallenge} />
                <ChallengeRow title={`${prefix}Monthly Challenges`} items={monthlyItems.filter((c) => c.sport === key)} onOpen={openChallenge} />
              </div>
            );
          })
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
        {shownPast.length > 0 && <ChallengeRow title="Past Challenges" items={shownPast} onOpen={openChallenge} />}

        <OverallRankings />
      </main>

      <BottomNav wide />
    </div>
  );
}
