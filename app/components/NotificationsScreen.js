"use client";

import { useEffect } from "react";
import Link from "next/link";
import TopBar from "@/app/components/TopBar";
import BottomNav from "@/app/components/BottomNav";
import { useAuth } from "@/app/lib/AuthContext";
import { useChallenges } from "@/app/lib/ChallengesContext";
import { useNotifications } from "@/app/lib/challengeFlags";

function formatTimestamp(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

// Server-stored notifications (result reviews, placement bonuses). Opening this screen marks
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
              <p className="mt-2 text-[11px] text-muted-2">{formatTimestamp(n.createdAt)}</p>
            </article>
          ))}
        </div>
      </main>
      <BottomNav />
    </div>
  );
}
