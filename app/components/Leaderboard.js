"use client";

import { useRouter } from "next/navigation";
import { usePointsLeaderboard } from "@/app/lib/ChallengesContext";
import PointsLeaderboardList from "@/app/components/PointsLeaderboardList";

// Home-feed preview of the global points leaderboard: top 5, plus your own row if you're lower.
export default function Leaderboard() {
  const router = useRouter();
  const board = usePointsLeaderboard(5);

  return (
    <section className="mx-4 mt-6 overflow-hidden rounded-2xl border border-border-subtle bg-surface">
      <div className="flex items-center justify-between px-4 pt-4">
        <div className="flex items-center gap-2">
          <h2 className="text-base font-bold text-foreground">Leaderboard</h2>
          <span className="flex items-center gap-1 rounded-full bg-rival-red/15 px-2 py-0.5 text-[10px] font-bold text-rival-red">
            <span className="h-1.5 w-1.5 animate-pulse-live rounded-full bg-rival-red" />
            LIVE
          </span>
        </div>
        <button onClick={() => router.push("/challenges#overall-rankings")} className="text-xs font-semibold text-rival-red">
          Full board
        </button>
      </div>

      <div className="mt-2">
        <PointsLeaderboardList board={board} />
      </div>
    </section>
  );
}
