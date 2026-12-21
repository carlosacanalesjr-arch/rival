"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import TopBar from "@/app/components/TopBar";
import BottomNav from "@/app/components/BottomNav";
import CardCarousel from "@/app/components/CardCarousel";
import { useChallenges } from "@/app/lib/ChallengesContext";
import { useAuth } from "@/app/lib/AuthContext";
import { canOpenChallenge } from "@/app/lib/challengeCategories";
import CategoryIcon from "@/app/components/CategoryIcon";
import ChallengeJoinButton from "@/app/components/ChallengeJoinButton";
import ChallengesIntroCard from "@/app/components/ChallengesIntroCard";
import OverallRankings from "@/app/components/OverallRankings";
import { HomeChallengeCard } from "@/app/components/ChallengeCards";
import { formatGoalProgress } from "@/app/lib/runningGoals";
import { isTrainingChallenge } from "@/app/lib/strengthChallenges";
import { SECTION_SIZE, SECTIONS, browseUrl, isListed, isPast, orderChallenges, pinRank, sectionOf } from "@/app/lib/challengeLayout";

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

// One section: its first SECTION_SIZE cards in a swipeable row, the total, and "See all" (the full
// challenge menu with this section's filters).
function ChallengeSection({ title, hint, items, seeAll, onOpen, progress = false, testId }) {
  const router = useRouter();
  const shown = items.slice(0, SECTION_SIZE);
  return (
    <section className="mt-10" data-testid={testId}>
      <div className="flex items-start justify-between gap-3 px-4">
        <div className="min-w-0">
          <h2 className="text-heading text-foreground">
            {title}
            <span className="ml-2 text-meta font-normal text-muted-2">{items.length}</span>
          </h2>
          {hint && <p className="mt-0.5 text-meta text-muted-2">{hint}</p>}
        </div>
        {seeAll && (
          <button onClick={() => router.push(seeAll)} className="-my-1 min-h-11 shrink-0 px-1 text-meta font-semibold text-rival-red">
            See all
          </button>
        )}
      </div>
      <div className="mt-4">
        {shown.length > 0 ? (
          <CardCarousel label={title} dots={false}>
            {shown.map((c) => (progress ? <HomeChallengeCard key={c.id} c={c} showProgress /> : <ChallengeCard key={c.id} challenge={c} onOpen={onOpen} />))}
          </CardCarousel>
        ) : (
          <div className="mx-4 flex min-h-20 items-center justify-center rounded-3xl border border-dashed border-border-subtle px-6 text-center text-meta text-muted-2">
            Nothing here right now. Check back soon.
          </div>
        )}
      </div>
    </section>
  );
}

// The Challenges page: My Challenges, then Starting soon / Compete / Personal, three cards each
// (app/lib/challengeLayout.js), each with "See all" to the full menu (/challenges/browse) where
// members filter by category, type, length and joined, and search.
export default function ChallengesScreen() {
  const router = useRouter();
  const { challenges, points, judgingCount } = useChallenges();
  const { user } = useAuth();
  const isTrainer = Boolean(user?.isTrainer);
  const [now] = useState(() => Date.now());

  // Categories that haven't launched are left out here (the menu shows them as Coming Soon);
  // trainer/admin accounts see them.
  const visible = challenges.filter((c) => canOpenChallenge(c, isTrainer));
  const listed = visible.filter(isListed);
  const mine = orderChallenges(
    listed.filter((c) => c.joined),
    now
  );
  const bySection = Object.fromEntries(
    SECTIONS.map(({ key }) => [
      key,
      orderChallenges(
        listed.filter((c) => !c.joined && sectionOf(c) === key),
        now
      ),
    ])
  );
  const past = orderChallenges(visible.filter(isPast), now).reverse();
  const totalOpen = listed.length;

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
          {/* The full menu: filters, search, every category. */}
          <button
            onClick={() => router.push(browseUrl())}
            className="mt-5 flex min-h-12 w-full items-center gap-3 rounded-2xl border border-border-subtle bg-surface px-4 py-3 text-left"
            data-testid="browse-all"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="shrink-0 text-muted-2" aria-hidden>
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
            <span className="flex-1 text-body text-muted-2">Search and filter all challenges</span>
            <span className="text-meta text-muted-2">{totalOpen}</span>
          </button>
        </div>

        <div className="px-4 pt-6 empty:hidden">
          <ChallengesIntroCard />
        </div>

        {mine.length > 0 && (
          <ChallengeSection
            testId="section-mine"
            title="My Challenges"
            items={mine}
            progress
            seeAll={browseUrl({ joined: "yes" })}
            onOpen={openChallenge}
          />
        )}
        {SECTIONS.map((section) => (
          <ChallengeSection
            key={section.key}
            testId={`section-${section.key}`}
            title={section.title}
            hint={section.hint}
            items={bySection[section.key]}
            seeAll={browseUrl(section.filters)}
            onOpen={openChallenge}
          />
        ))}
        {past.length > 0 && (
          <ChallengeSection testId="section-past" title="Past Challenges" items={past} seeAll={browseUrl({ past: true })} onOpen={openChallenge} />
        )}

        <OverallRankings />
      </main>

      <BottomNav wide />
    </div>
  );
}
