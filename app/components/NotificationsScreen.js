"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import TopBar from "@/app/components/TopBar";
import BottomNav from "@/app/components/BottomNav";
import { useAuth } from "@/app/lib/AuthContext";
import { useChallenges } from "@/app/lib/ChallengesContext";
import { useNotifications } from "@/app/lib/challengeFlags";
import { removeMyTag } from "@/app/lib/stories";
import { POINTS_COPY } from "@/app/lib/pointsMessages";
import DownloadVideoButton from "@/app/components/strength/DownloadVideoButton";

// "Remove tag" on a story-tag notification. Removing a tag from an expired (already deleted)
// story is a no-op, which is fine: the tag is gone either way.
function RemoveStoryTagButton({ userId, storyId }) {
  const [state, setState] = useState("idle"); // idle | busy | done | error
  if (state === "done") return <p className="mt-2 text-xs font-semibold text-muted-2">Tag removed</p>;
  return (
    <button
      onClick={async () => {
        setState("busy");
        try {
          await removeMyTag(userId, storyId);
          setState("done");
        } catch (err) {
          console.error(err);
          setState("error");
        }
      }}
      disabled={state === "busy"}
      className="mt-2 min-h-9 rounded-full border border-border-subtle px-3 text-xs font-semibold text-foreground disabled:opacity-50"
    >
      {state === "busy" ? "Removing…" : state === "error" ? "Couldn't remove — try again" : "Remove tag"}
    </button>
  );
}

function formatTimestamp(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

// Server-stored notifications (result reviews, placement bonuses, Running join reminders). Opening this screen marks
// everything read (see useNotifications), so the bell's badge clears here too.
export default function NotificationsScreen() {
  const { user, initializing } = useAuth();
  const { items, loading } = useNotifications();
  const { markNotificationsRead } = useChallenges();

  useEffect(() => {
    if (!loading) markNotificationsRead();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once the list has loaded
  }, [loading]);

  return (
    <div className="flex min-h-screen flex-1 flex-col bg-background">
      <TopBar />
      <main className="mx-auto w-full max-w-md flex-1 px-4 pb-24 pt-5">
        <h1 className="text-xl font-extrabold text-foreground">Notifications</h1>

        <div className="mt-4 space-y-2">
          {!initializing && !user && (
            <p className="rounded-2xl border border-border-subtle bg-surface p-4 text-sm text-muted-2">
              <Link href="/login" className="font-semibold text-rival-red">
                Sign in
              </Link>{" "}
              to see your notifications.
            </p>
          )}
          {user && loading && (
            <p className="rounded-2xl border border-border-subtle bg-surface p-4 text-sm text-muted-2">Loading…</p>
          )}
          {user && !loading && items.length === 0 && (
            <p className="rounded-2xl border border-border-subtle bg-surface p-4 text-sm text-muted-2">
              You&apos;re all caught up.
            </p>
          )}
          {items.map((n) => (
            <article
              key={n.id}
              className={`rounded-2xl border p-4 ${n.read ? "border-border-subtle bg-surface" : "border-rival-red/30 bg-rival-red/5"}`}
            >
              <div className="flex items-start justify-between gap-3">
                <p className="text-sm font-bold text-foreground">{n.title}</p>
                {!n.read && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-rival-red" aria-label="Unread" />}
              </div>
              <p className="mt-1 text-sm leading-relaxed text-muted">{n.body}</p>
              {n.action?.type === "story_tag" && user && <RemoveStoryTagButton userId={user.id} storyId={n.action.storyId} />}
              {n.action?.type === "open_challenge" && typeof n.action.challengeId === "string" && (
                <Link
                  href={`/challenges/${encodeURIComponent(n.action.challengeId)}${n.action.log ? "?submit=1" : ""}`}
                  className="mt-2 inline-flex min-h-9 items-center rounded-full border border-border-subtle px-3 text-xs font-semibold text-foreground"
                >
                  {n.action.log ? n.action.label || "Log it" : "View challenge"}
                </Link>
              )}
              {n.action?.type === "download_video" && typeof n.action.challengeId === "string" && user && (
                <DownloadVideoButton challengeId={n.action.challengeId} />
              )}
              {n.action?.type === "open_judging" && (
                <Link
                  href="/judging"
                  className="mt-2 inline-flex min-h-9 items-center rounded-full border border-border-subtle px-3 text-xs font-semibold text-foreground"
                >
                  Judge it
                </Link>
              )}
              {n.action?.type === "open_challenges" && (
                <Link
                  href="/challenges"
                  className="mt-2 inline-flex min-h-9 items-center rounded-full border border-border-subtle px-3 text-xs font-semibold text-foreground"
                >
                  View challenges
                </Link>
              )}
              {n.action?.type === "open_event" && typeof n.action.eventId === "string" && /^(official-)?[0-9a-f-]{36}$/.test(n.action.eventId) && (
                <Link
                  href={`/explore/events/${n.action.eventId}`}
                  className="mt-2 inline-flex min-h-9 items-center rounded-full border border-border-subtle px-3 text-xs font-semibold text-foreground"
                  data-testid="notification-open-event"
                >
                  View event
                </Link>
              )}
              {n.action?.type === "open_business" && (
                <Link
                  href="/business"
                  className="mt-2 inline-flex min-h-9 items-center rounded-full border border-border-subtle px-3 text-xs font-semibold text-foreground"
                  data-testid="notification-open-business"
                >
                  Open partner area
                </Link>
              )}
              {n.action?.type === "open_shop" && (
                <Link
                  href="/shop"
                  className="mt-2 inline-flex min-h-9 items-center rounded-full border border-border-subtle px-3 text-xs font-semibold text-foreground"
                >
                  {POINTS_COPY.notification.button}
                </Link>
              )}
              <p className="mt-2 text-[11px] text-muted-2">{formatTimestamp(n.createdAt)}</p>
            </article>
          ))}
        </div>
      </main>
      <BottomNav />
    </div>
  );
}
