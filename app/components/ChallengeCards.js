"use client";

import { useRouter } from "next/navigation";
import { useChallenges } from "@/app/lib/ChallengesContext";
import ChallengeJoinButton from "@/app/components/ChallengeJoinButton";
import CategoryIcon from "@/app/components/CategoryIcon";
import { endsInLabel } from "@/app/lib/challengeDates";
import CardCarousel from "@/app/components/CardCarousel";
import { formatMilesProgress } from "@/app/lib/runningGoals";
import { useAuth } from "@/app/lib/AuthContext";
import { canOpenChallenge } from "@/app/lib/challengeCategories";

export default function ChallengeCards() {
  const router = useRouter();
  const { challenges: all } = useChallenges();
  const { user } = useAuth();
  // Running mileage goals show here only once joined (including next week's / month's, before
  // they start), until they end. Categories that haven't launched (challengeCategories.js) are
  // left out, except for trainer/admin accounts.
  const challenges = all.filter(
    (c) => canOpenChallenge(c, user?.isTrainer) && (c.kind !== "running-goal" || (c.joined && !c.ended))
  );

  return (
    <section className="mt-8">
      <div className="flex items-baseline justify-between px-4">
        <h2 className="text-heading text-foreground">Active Challenges</h2>
        <button
          onClick={() => router.push("/challenges")}
          className="-my-2 min-h-11 px-1 text-meta font-semibold text-rival-red"
        >
          See all
        </button>
      </div>
      <div className="mt-4">
        <CardCarousel label="Active challenges">
        {challenges.map((c) => (
          <div
            key={c.id}
            role="link"
            tabIndex={0}
            onClick={() => router.push(`/challenges/${c.id}`)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                router.push(`/challenges/${c.id}`);
              }
            }}
            className="flex w-64 shrink-0 cursor-pointer flex-col rounded-3xl border border-border-subtle bg-surface p-5"
          >
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rival-red/10 text-rival-red">
                <CategoryIcon category={c.category} size={20} />
              </span>
              <div className="min-w-0">
                <p className="truncate text-subheading text-foreground">{c.title}</p>
                <p className="text-meta text-muted-2">
                  {c.kind === "running-goal"
                    ? `${c.dateRange} · ${c.upcoming ? `Starts ${c.startLabel}` : endsInLabel(c)}`
                    : endsInLabel(c)}
                </p>
              </div>
            </div>
            <p className="mt-3 line-clamp-2 text-body text-muted">{c.summary}</p>
            <p className="mt-3 text-meta text-muted-2">
              {c.kind === "running-goal" && c.joined && !c.disqualified
                ? `${formatMilesProgress(c.myResult?.score, c.goalMiles)}${c.completed ? " · Goal reached 🏅" : ""}`
                : `${c.participants.toLocaleString()} joined`}
            </p>
            <div className="mt-auto pt-4">
              <ChallengeJoinButton challenge={c} size="sm" className="w-full" />
            </div>
          </div>
        ))}
        </CardCarousel>
      </div>
    </section>
  );
}
