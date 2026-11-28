"use client";

import Link from "next/link";

const RANK_COLOR = { 1: "text-yellow-400", 2: "text-foreground-secondary", 3: "text-orange-400" };

function Row({ entry, pinned = false }) {
  return (
    <li className={`flex items-center gap-3 px-4 py-3 ${entry.isSelf ? "bg-rival-red/5" : ""} ${pinned ? "border-t-2 border-dashed border-border-subtle" : ""}`}>
      <span className={`w-6 shrink-0 text-sm font-extrabold ${RANK_COLOR[entry.rank] ?? "text-muted-2"}`}>{entry.rank}</span>
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface-raised text-xs font-bold text-foreground">
        {entry.initials}
      </span>
      <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
        {entry.name}
        {entry.isSelf && <span className="ml-1.5 text-[10px] font-bold text-rival-red">YOU</span>}
      </span>
      <span className="shrink-0 text-right text-sm font-bold text-foreground">
        {entry.points.toLocaleString()}
        <span className="ml-1 text-[10px] font-normal text-muted-2">pts</span>
      </span>
    </li>
  );
}

function Message({ children }) {
  return <p className="px-4 py-6 text-center text-sm text-muted-2">{children}</p>;
}

// Rows for the global points leaderboard, shared by the home widget and /board. When the
// signed-in member is ranked but outside the rows shown, their own row is pinned underneath.
export default function PointsLeaderboardList({ board }) {
  const { entries, me, loading, error, signedOut } = board;

  if (signedOut) {
    return (
      <Message>
        <Link href="/login" className="font-semibold text-rival-red">
          Sign in
        </Link>{" "}
        to see the leaderboard.
      </Message>
    );
  }
  if (loading) return <Message>Loading…</Message>;
  if (error) return <Message>{error}</Message>;
  if (entries.length === 0) {
    return (
      <Message>
        No points on the board yet.{" "}
        <Link href="/challenges" className="font-semibold text-rival-red">
          Join a challenge
        </Link>{" "}
        to be first.
      </Message>
    );
  }

  const showPinned = me && !entries.some((e) => e.isSelf);
  return (
    <ul className="divide-y divide-border-subtle">
      {entries.map((entry) => (
        <Row key={entry.id} entry={entry} />
      ))}
      {showPinned && <Row entry={me} pinned />}
    </ul>
  );
}
