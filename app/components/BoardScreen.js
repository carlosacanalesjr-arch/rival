"use client";

import TopBar from "@/app/components/TopBar";
import BottomNav from "@/app/components/BottomNav";
import { usePointsLeaderboard } from "@/app/lib/ChallengesContext";
import PointsLeaderboardList, { trendCaption } from "@/app/components/PointsLeaderboardList";

// Full-page global points leaderboard (the home widget's "Full board" link and the bottom-nav
// "Board" tab): top 50 by points earned from challenges, plus your own row if you're lower.
export default function BoardScreen() {
  const board = usePointsLeaderboard(50);

  return (
    <div className="flex min-h-screen flex-1 flex-col bg-background">
      <TopBar />

      <main className="mx-auto w-full max-w-md flex-1 pb-24">
        <div className="px-4 pt-5">
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-extrabold text-foreground">Leaderboard</h1>
            <span className="flex items-center gap-1 rounded-full bg-rival-red/15 px-2 py-0.5 text-[10px] font-bold text-rival-red">
              <span className="h-1.5 w-1.5 animate-pulse-live rounded-full bg-rival-red" />
              LIVE
            </span>
          </div>
          <p className="mt-1 text-sm text-muted">
            Points earned from challenges.
            {board.players > 0 && ` ${board.players.toLocaleString()} ranked.`}
          </p>
          {board.players > 0 && trendCaption(board.trendSince) && (
            <p className="mt-0.5 text-xs text-muted-2">{trendCaption(board.trendSince)}</p>
          )}
        </div>

        <div className="mx-4 mt-4 overflow-hidden rounded-2xl border border-border-subtle bg-surface">
          <PointsLeaderboardList board={board} />
        </div>
      </main>

      <BottomNav />
    </div>
  );
}
