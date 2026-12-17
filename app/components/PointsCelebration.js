"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/app/lib/AuthContext";
import { useChallenges } from "@/app/lib/ChallengesContext";
import { authFetch } from "@/app/lib/authFetch";
import { POINTS_CHECK_EVENT } from "@/app/lib/pointsCheck";
import { POINTS_COPY, celebrationText } from "@/app/lib/pointsMessages";

const PENDING_TOAST_MS = 5000;

// The points pop-up. Checks for new points on app load, when the app comes back into view, and
// right after anything that can earn them (requestPointsCheck in app/lib/pointsCheck.js).
// Earned points: "Congrats! You earned X pts..." plus where the member stands against the Shop
// tiers, with "Shop now" / "Save my points" the first time a tier is reached. Only pending points:
// a smaller message at the top that goes away by itself. Wording: app/lib/pointsMessages.js.
export default function PointsCelebration() {
  const { user } = useAuth();
  const { refresh } = useChallenges();
  const router = useRouter();
  const [shown, setShown] = useState(null); // celebrationText(...) result
  const busy = useRef(false);
  const showing = useRef(false);
  const timer = useRef(null);
  const userId = user?.id || null;

  const close = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    showing.current = false;
    setShown(null);
  }, []);

  const check = useCallback(async () => {
    if (!userId || busy.current || showing.current) return;
    busy.current = true;
    try {
      const res = await authFetch("/api/points/celebration");
      if (!res.ok) return;
      const { celebration, delivered } = await res.json();
      // New bell entries or new points: update the bell count and balances.
      if (delivered > 0 || celebration?.earned > 0) refresh();
      if (!celebration) return;
      // Seen as soon as it's shown, so another tab or reload doesn't show it again.
      authFetch("/api/points/celebration", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: celebration.ids }),
      }).catch(() => {});
      const text = celebrationText(celebration);
      if (!text.headline && !text.pendingLine) return;
      showing.current = true;
      setShown(text);
      if (!text.headline) timer.current = setTimeout(close, PENDING_TOAST_MS);
    } catch (err) {
      console.error("Couldn't check for new points", err);
    } finally {
      busy.current = false;
    }
  }, [userId, refresh, close]);

  useEffect(() => {
    if (!userId) return;
    // A moment after load, so the app's first requests go first.
    const first = setTimeout(check, 1200);
    // Right after an action: give the server a beat to finish paying.
    let soon = null;
    const onCheck = () => {
      if (soon) clearTimeout(soon);
      soon = setTimeout(check, 400);
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") check();
    };
    window.addEventListener(POINTS_CHECK_EVENT, onCheck);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(first);
      if (soon) clearTimeout(soon);
      window.removeEventListener(POINTS_CHECK_EVENT, onCheck);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [userId, check]);

  // Closing a message checks again, in case more points came in while it was open.
  const dismiss = () => {
    close();
    setTimeout(check, 300);
  };

  useEffect(() => () => timer.current && clearTimeout(timer.current), []);

  if (!shown || !userId) return null;

  // Only pending points: the smaller message.
  if (!shown.headline) {
    return (
      <div className="pointer-events-none fixed inset-x-0 top-16 z-[60] flex justify-center px-4" aria-live="polite">
        <button
          type="button"
          onClick={dismiss}
          className="pointer-events-auto w-full max-w-sm rounded-2xl border border-border-subtle bg-surface-raised px-4 py-3 text-left text-sm font-semibold text-foreground shadow-lg"
        >
          {shown.pendingLine}
        </button>
      </div>
    );
  }

  const shopNow = () => {
    dismiss();
    router.push("/shop");
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="points-celebration-title"
      className="fixed inset-0 z-[60] flex items-end justify-center bg-black/70 p-4 sm:items-center"
      onClick={dismiss}
    >
      <div
        className="w-full max-w-sm rounded-3xl border border-border-subtle bg-surface p-6 text-center shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-rival-red/15 text-rival-red" aria-hidden>
          <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4Z" />
            <path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3" />
          </svg>
        </div>
        <p id="points-celebration-title" className="mt-4 text-lg font-extrabold leading-snug text-foreground">
          {shown.headline}
        </p>
        {shown.tierLine && (
          <p className={`mt-2 text-sm ${shown.showShop ? "font-bold text-rival-red" : "text-foreground-secondary"}`}>{shown.tierLine}</p>
        )}
        {shown.pendingLine && <p className="mt-3 text-xs text-muted-2">{shown.pendingLine}</p>}

        <div className="mt-6 space-y-2">
          {shown.showShop ? (
            <>
              <button type="button" onClick={shopNow} className="min-h-12 w-full rounded-full bg-rival-red text-sm font-bold text-white">
                {POINTS_COPY.buttons.shop}
              </button>
              <button
                type="button"
                onClick={dismiss}
                className="min-h-12 w-full rounded-full border border-border-subtle text-sm font-bold text-foreground"
              >
                {POINTS_COPY.buttons.save}
              </button>
            </>
          ) : (
            <button type="button" onClick={dismiss} className="min-h-12 w-full rounded-full bg-rival-red text-sm font-bold text-white">
              {POINTS_COPY.buttons.close}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
