"use client";

import { usePointsLeaderboard } from "@/app/lib/ChallengesContext";
import PointsLeaderboardList, { trendCaption } from "@/app/components/PointsLeaderboardList";

// The global points leaderboard, at the bottom of the Challenges page (it used to be the "Board"
// tab, which the Shop replaced; /board now redirects here). Top 50 by lifetime points, plus your
// own row if you're lower. Lifetime points never go down from shopping.
export default function OverallRankings() {
  const board = usePointsLeaderboard(50);

  return (
    <section id="overall-rankings" className="mt-12 scroll-mt-20">
      <div className="px-4">
        <div className="flex items-center gap-2">
          <h2 className="text-heading text-foreground">Overall Rankings</h2>
          <span className="flex items-center gap-1 rounded-full bg-rival-red/15 px-2 py-0.5 text-[10px] font-bold text-rival-red">
            <span className="h-1.5 w-1.5 animate-pulse-live rounded-full bg-rival-red" />
            LIVE
          </span>
        </div>
        <p className="mt-1 text-sm text-muted">
          Lifetime points from challenges and programs.
          {board.players > 0 && ` ${board.players.toLocaleString()} ranked.`}
        </p>
        {board.players > 0 && trendCaption(board.trendSince) && (
          <p className="mt-0.5 text-xs text-muted-2">{trendCaption(board.trendSince)}</p>
        )}
      </div>

      <div className="mx-4 mt-4 overflow-hidden rounded-2xl border border-border-subtle bg-surface lg:max-w-md">
        <PointsLeaderboardList board={board} />
      </div>
    </section>
  );
}
