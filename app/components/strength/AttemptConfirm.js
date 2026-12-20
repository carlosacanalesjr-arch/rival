"use client";

import { ATTEMPT_WARNING } from "@/app/lib/challengeAttempts";

// Shown over a competitive submit form before every attempt after the first
// (app/lib/challengeAttempts.js): only the best result counts.
export default function AttemptConfirm({ onConfirm, onCancel }) {
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 px-6" role="dialog" aria-modal="true" aria-labelledby="attempt-confirm-title">
      <div className="w-full max-w-sm rounded-2xl border border-border-subtle bg-surface p-5">
        <h3 id="attempt-confirm-title" className="text-base font-bold text-foreground">
          Only your best counts
        </h3>
        <p className="mt-2 text-sm text-muted">{ATTEMPT_WARNING}</p>
        <div className="mt-5 flex gap-2">
          <button type="button" onClick={onCancel} className="btn btn-secondary flex-1">
            Cancel
          </button>
          <button type="button" onClick={onConfirm} className="btn btn-primary flex-1">
            Got it, submit
          </button>
        </div>
      </div>
    </div>
  );
}

// "Your best: 42 reps · Attempts: 3" for the top of a submit form, or null before the first.
export function BestSoFar({ challenge, format }) {
  const mine = challenge.myResult;
  if (mine?.score == null) return null;
  return (
    <p className="rounded-xl border border-border-subtle bg-background px-3 py-2 text-xs text-muted" data-testid="best-so-far">
      Your best: <span className="font-semibold text-foreground">{format(mine.score)}</span>
      {mine.attempts ? ` · Attempts: ${mine.attempts}` : ""}. Beat it and it replaces your result.
    </p>
  );
}
