"use client";

import { useRouter } from "next/navigation";
import { useChallenges } from "@/app/lib/ChallengesContext";
import ChallengeJoinButton from "@/app/components/ChallengeJoinButton";
import CategoryIcon from "@/app/components/CategoryIcon";
import { endsInLabel } from "@/app/lib/challengeDates";

export default function ChallengeCards() {
  const router = useRouter();
  const { challenges } = useChallenges();

  return (
    <section className="mt-6">
      <div className="flex items-center justify-between px-4">
        <h2 className="text-base font-bold text-foreground">Active Challenges</h2>
        <button onClick={() => router.push("/challenges")} className="text-xs font-semibold text-rival-red">
          See all
        </button>
      </div>
      <div className="no-scrollbar mt-3 flex gap-3 overflow-x-auto px-4 pb-1">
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
            className="relative w-52 shrink-0 cursor-pointer overflow-hidden rounded-2xl border border-border-subtle bg-surface p-4"
          >
            <div
              className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-rival-red to-orange-500"
              aria-hidden
            />
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-rival-red/15 text-rival-red">
                <CategoryIcon category={c.category} size={16} />
              </span>
              <p className="min-w-0 truncate text-sm font-bold text-foreground">{c.title}</p>
            </div>
            <p className="mt-0.5 text-xs text-muted">
              {c.category} · {endsInLabel(c)}
            </p>
            {c.postedDate && <p className="mt-0.5 text-[11px] text-muted-2">Posted {c.postedDate}</p>}

            <div className="mt-3">
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-raised">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-rival-red to-orange-500"
                  style={{ width: `${c.progress}%` }}
                />
              </div>
              <p className="mt-1 text-[11px] text-muted-2">
                {c.progress}% complete
              </p>
            </div>

            <div className="mt-3 flex items-center justify-between">
              <span className="text-[11px] text-muted-2">
                {c.participants.toLocaleString()} joined
              </span>
              <ChallengeJoinButton challenge={c} className="px-4 text-xs" />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
