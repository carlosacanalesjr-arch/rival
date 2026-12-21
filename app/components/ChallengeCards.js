"use client";

import { useRouter } from "next/navigation";
import { useChallenges } from "@/app/lib/ChallengesContext";
import { useAuth } from "@/app/lib/AuthContext";
import { canOpenChallenge } from "@/app/lib/challengeCategories";
import ChallengeJoinButton from "@/app/components/ChallengeJoinButton";
import CategoryIcon from "@/app/components/CategoryIcon";
import { endsInLabel, isChallengeNotStarted } from "@/app/lib/challengeDates";
import CardCarousel from "@/app/components/CardCarousel";
import { formatGoalProgress } from "@/app/lib/runningGoals";
import { formatChallengeScore } from "@/app/lib/customChallenges";
import { SECTION_SIZE, orderChallenges } from "@/app/lib/challengeLayout";
import { useState } from "react";

// Home's two challenge rows, each SECTION_SIZE cards and a "See all" link to the full challenge
// menu (/challenges/browse). Ended challenges never show here.
//   My Challenges        what the member has joined that hasn't ended (including next week's /
//                        month's Running goals before they start), with progress.
//   Upcoming Challenges  challenges that haven't started yet and can be joined now.
// Order: pinned first, then the soonest start, then the most joined (app/lib/challengeLayout.js).

export function whenLabel(c) {
  if (c.rolling) return c.joined && c.trainingProgress?.hundred ? `Day ${c.trainingProgress.hundred.day} of 100` : "Starts the day you join";
  if (c.kind === "running-goal") return `${c.dateRange} · ${c.upcoming ? `Starts ${c.startLabel}` : endsInLabel(c)}`;
  return c.upcoming ? `Starts ${c.startLabel}` : endsInLabel(c);
}

export function ChallengeProgress({ c }) {
  if (c.disqualified) return <p className="mt-3 text-meta text-muted-2">Result removed after review</p>;
  const runningGoal = c.kind === "running-goal";
  const training = c.trainingProgress; // Strength training challenges
  const text = runningGoal
    ? formatGoalProgress(c.sport, c.myResult?.score, c.goalAmount)
    : training
      ? training.label
      : c.myResult?.score != null
        ? `${formatChallengeScore(c, c.myResult.score)} submitted`
        : "No result yet";
  const done = runningGoal || training ? c.completed : c.myResult?.score != null;
  return (
    <div className="mt-3">
      <div className="flex items-center justify-between text-meta">
        <span className="font-semibold text-foreground">{text}</span>
        {(runningGoal || training) && c.completed && <span className="font-semibold text-emerald-400">Goal reached 🏅</span>}
      </div>
      <div
        className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-surface-raised"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={c.progress}
        aria-label={`${c.title} progress`}
      >
        <div className={`h-full rounded-full ${done ? "bg-emerald-500" : "bg-rival-red"}`} style={{ width: `${c.progress}%` }} />
      </div>
    </div>
  );
}

// Also the My Challenges cards on the Challenges page.
export function HomeChallengeCard({ c, showProgress, className = "w-64 shrink-0" }) {
  const router = useRouter();
  const open = () => router.push(`/challenges/${c.id}`);
  return (
    <div
      role="link"
      tabIndex={0}
      onClick={open}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          open();
        }
      }}
      className={`flex cursor-pointer flex-col rounded-3xl border border-border-subtle bg-surface p-5 ${className}`}
    >
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rival-red/10 text-rival-red">
          <CategoryIcon category={c.category} size={20} />
        </span>
        <div className="min-w-0">
          <p className="truncate text-subheading text-foreground">{c.title}</p>
          <p className="text-meta text-muted-2">{whenLabel(c)}</p>
        </div>
      </div>
      <p className="mt-3 line-clamp-2 text-body text-muted">{c.summary}</p>
      {showProgress ? (
        <ChallengeProgress c={c} />
      ) : (
        <p className="mt-3 text-meta text-muted-2">{c.participants.toLocaleString()} joined</p>
      )}
      <div className="mt-auto pt-4">
        <ChallengeJoinButton challenge={c} size="sm" className="w-full" />
      </div>
    </div>
  );
}

function Row({ title, items, empty, showProgress, seeAll }) {
  const router = useRouter();
  const shown = items.slice(0, SECTION_SIZE);
  return (
    <section className="mt-8">
      <div className="flex items-baseline justify-between px-4">
        <h2 className="text-heading text-foreground">
          {title}
          {items.length > 0 && <span className="ml-2 text-meta font-normal text-muted-2">{items.length}</span>}
        </h2>
        {seeAll && (
          <button onClick={() => router.push(seeAll)} className="-my-2 min-h-11 px-1 text-meta font-semibold text-rival-red">
            See all
          </button>
        )}
      </div>
      <div className="mt-4">
        {shown.length > 0 ? (
          <CardCarousel label={title} dots={false}>
            {shown.map((c) => (
              <HomeChallengeCard key={c.id} c={c} showProgress={showProgress} />
            ))}
          </CardCarousel>
        ) : (
          <div className="mx-4 flex min-h-24 items-center justify-center rounded-3xl border border-dashed border-border-subtle px-6 text-center text-meta text-muted-2">
            {empty}
          </div>
        )}
      </div>
    </section>
  );
}

export default function ChallengeCards() {
  const { challenges } = useChallenges();
  const { user } = useAuth();
  const [now] = useState(() => Date.now());

  // Categories that haven't launched (challengeCategories.js) are left out, except for
  // trainer/admin accounts.
  const visible = challenges.filter((c) => canOpenChallenge(c, user?.isTrainer));
  const mine = orderChallenges(
    visible.filter((c) => c.joined && !c.ended),
    now
  );
  const upcoming = orderChallenges(
    visible.filter((c) => !c.joined && !c.ended && c.joinable && isChallengeNotStarted(c)),
    now
  );

  return (
    <>
      {user && (
        <Row
          title="My Challenges"
          items={mine}
          showProgress
          seeAll={mine.length ? "/challenges" : null}
          empty="You haven't joined any challenges yet. Join one below to start earning points."
        />
      )}
      <Row title="Upcoming Challenges" items={upcoming} seeAll="/challenges" empty="No upcoming challenges right now. Check back soon." />
    </>
  );
}
