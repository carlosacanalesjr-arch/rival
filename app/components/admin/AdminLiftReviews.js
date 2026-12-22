"use client";

import { useCallback, useEffect, useState } from "react";
import { decideLiftReview, fetchLiftReviews } from "@/app/lib/liftClient";
import { formatKg, INVALID_PENALTY_NOTE, PR_POINTS, REVIEW_PR_VIDEOS } from "@/app/lib/liftLog";

// /admin/strength: Olympic Weightlifting PR videos (app/lib/liftLog.js). With REVIEW_PR_VIDEOS on,
// a member's monthly PR points are pending until one of that month's PR videos is approved; a
// disputed PR video shows here too. Rejecting one stops the PR counting and takes the month's
// points back unless another PR video from that month still counts.
export default function AdminLiftReviews() {
  const [items, setItems] = useState(null);
  const [error, setError] = useState(null);
  const load = useCallback(async () => {
    const result = await fetchLiftReviews();
    if (!result.ok) return setError(result.error || "Couldn't load the PR videos.");
    setItems(Object.values(result).filter((v) => v && typeof v === "object" && v.logId));
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads once on mount
    load();
  }, [load]);

  return (
    <section className="space-y-3" data-testid="lift-reviews">
      <div>
        <h2 className="text-lg font-bold text-foreground">Olympic Weightlifting PR videos</h2>
        <p className="mt-1 text-meta text-muted-2">
          {REVIEW_PR_VIDEOS
            ? `A member's ${PR_POINTS} monthly PR points are pending until you approve one of that month's PR videos. `
            : `Monthly PR points are paid straight away (review is off in app/lib/liftLog.js). `}
          Check the plates are shown at the start, the full lift, and the one-time code at the end (at most 60 seconds). Disputed PR videos show here too.
        </p>
      </div>
      {error && <p className="text-sm text-rival-red">{error}</p>}
      {items && items.length === 0 && <p className="text-sm text-muted">Nothing to review.</p>}
      {(items || []).map((item) => (
        <LiftReviewCard key={`${item.challengeId}:${item.userId}:${item.logId}`} item={item} onDone={load} />
      ))}
    </section>
  );
}

function LiftReviewCard({ item, onDone }) {
  const [pending, setPending] = useState(null);
  const [error, setError] = useState(null);
  const decide = async (decision) => {
    if (decision === "reject" && !window.confirm(`Reject ${item.name}'s PR video? The PR stops counting, the month's points go unless another PR video counts, and they lose ${INVALID_PENALTY_NOTE}.`)) return;
    setPending(decision);
    setError(null);
    const result = await decideLiftReview(item, decision);
    setPending(null);
    if (!result.ok) return setError(result.error || "Couldn't save.");
    onDone();
  };
  const entered = item.entered && item.entered.unit === "lb" ? ` (${item.entered.weight} lb entered)` : "";
  return (
    <div className="rounded-xl border border-border-subtle bg-surface p-3" data-testid="lift-review">
      <p className="text-sm font-bold text-foreground">
        {item.name} · {formatKg(item.kg)}
        {entered}
      </p>
      <p className="text-[11px] text-muted-2">
        {item.challengeTitle} · {item.date}
        {item.previousBest != null ? ` · previous best ${formatKg(item.previousBest)}` : ""}
        {item.bodyweightKg ? ` · ${formatKg(item.bodyweightKg)} bodyweight` : ""}
        {item.videoSeconds ? ` · ${Math.round(item.videoSeconds)} sec video` : ""}
      </p>
      {item.proofCode && <p className="mt-1 text-xs text-muted">Code in the video: <span className="font-mono font-bold text-foreground">{item.proofCode}</span></p>}
      {item.dispute && (
        <p className="mt-2 rounded-lg bg-amber-400/10 p-2 text-xs text-amber-200">
          Disputed by {item.dispute.requesterName}: “{item.dispute.reason}”
        </p>
      )}
      {item.duplicateMedia?.length > 0 && <p className="mt-2 text-xs text-amber-300">This video matches one used before. Check the flags queue.</p>}
      {item.videoUrl ? (
        <video src={item.videoUrl} controls playsInline preload="metadata" className="mt-3 max-h-72 w-full rounded-lg border border-border-subtle bg-black" />
      ) : (
        <p className="mt-2 text-xs text-muted-2">The video is no longer available.</p>
      )}
      {item.reviewStatus && <p className="mt-2 text-xs text-muted">Already {item.reviewStatus}.</p>}
      {error && <p className="mt-2 text-xs text-rival-red">{error}</p>}
      <div className="mt-3 flex gap-2">
        <button type="button" disabled={Boolean(pending)} onClick={() => decide("approve")} className="btn btn-primary flex-1">
          {pending === "approve" ? "Saving…" : item.dispute ? "Video stands" : "Approve"}
        </button>
        <button type="button" disabled={Boolean(pending)} onClick={() => decide("reject")} className="btn btn-secondary flex-1 text-rival-red">
          {pending === "reject" ? "Saving…" : "Reject"}
        </button>
      </div>
    </div>
  );
}
