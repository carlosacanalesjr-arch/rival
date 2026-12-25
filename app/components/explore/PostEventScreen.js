"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/app/lib/AuthContext";
import { useEvents } from "@/app/lib/EventsContext";
import PostEventForm from "@/app/components/business/PostEventForm";

function BackIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="m15 18-6-6 6-6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// Explore > "Post an event": the admin only. Kairos partners post from their partner area
// (/business), for the admin's approval; members suggest events from Explore.
export default function PostEventScreen() {
  const router = useRouter();
  const { user, initializing } = useAuth();
  const { mode } = useEvents();
  const canPost = Boolean(user?.isTrainer);

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-border-subtle bg-background/90 px-4 py-3 backdrop-blur">
        <button onClick={() => router.back()} aria-label="Back" className="flex h-11 w-11 items-center justify-center text-foreground-secondary hover:text-foreground">
          <BackIcon />
        </button>
        <h1 className="text-base font-bold text-foreground">Post an event</h1>
      </header>
      <main className="mx-auto w-full max-w-md flex-1 px-4 pb-16 pt-4">
        {initializing ? null : !canPost ? (
          <div className="mt-10 text-center text-sm text-muted-2">
            <p>Events on Explore come from Kairos and approved partners.</p>
            <p className="mt-2">
              <Link href="/explore" className="font-semibold text-rival-red">Suggest an event</Link> or{" "}
              <Link href="/partner" className="font-semibold text-rival-red">become a Kairos partner</Link>.
            </p>
          </div>
        ) : (
          <>
            {mode === "local" && (
              <p className="mb-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-400">
                Events are saved on this device only until the events database update is run.
              </p>
            )}
            <PostEventForm onPosted={(event) => router.push(`/explore/events/${event.id}`)} />
          </>
        )}
      </main>
    </div>
  );
}
