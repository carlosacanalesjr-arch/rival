"use client";

import { useState } from "react";
import { useFlaggedResults } from "@/app/lib/challengeFlags";

function formatTimestamp(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

// Tally of reasons, most common first: [["Result seems unrealistic", 3], ["Other", 1]]
function reasonCounts(flags) {
  const counts = {};
  for (const f of flags) counts[f.reason] = (counts[f.reason] || 0) + 1;
  return Object.entries(counts).sort((a, b) => b[1] - a[1]);
}

function FlaggedResultCard({ result, onReview }) {
  const [pending, setPending] = useState(null); // decision in flight
  const [error, setError] = useState(null);
  const notes = result.flags.filter((f) => f.note);
  const latest = result.flags.reduce((max, f) => (f.createdAt > max ? f.createdAt : max), result.flags[0].createdAt);

  const decide = async (decision) => {
    setPending(decision);
    setError(null);
    const { ok } = await onReview(result.key, decision);
    if (!ok) {
      setError("Couldn't save that review. Try again.");
      setPending(null);
    }
  };

  return (
    <div className="rounded-xl border border-border-subtle bg-surface p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="rounded-full bg-rival-red/15 px-2 py-0.5 text-[10px] font-bold text-rival-red">
          Flagged {result.flags.length}×
        </span>
        <span className="text-[11px] text-muted-2">Last flagged {formatTimestamp(latest)}</span>
      </div>

      <div className="mt-3 flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-surface-raised text-xs font-bold text-foreground">
          {result.athleteInitials || "?"}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold text-foreground">{result.athleteName || "Unknown athlete"}</p>
          <p className="truncate text-xs text-muted">{result.challengeTitle || result.challengeId}</p>
          <p className="mt-1 text-sm font-extrabold text-foreground">
            {result.score?.toLocaleString?.() ?? result.score}
            <span className="ml-1 text-[10px] font-normal text-muted-2">{result.unit}</span>
          </p>
        </div>
      </div>

      {result.photoUrl ? (
        <a href={result.photoUrl} target="_blank" rel="noreferrer" className="mt-3 block">
          {/* eslint-disable-next-line @next/next/no-img-element -- runtime data URL, not a static asset */}
          <img
            src={result.photoUrl}
            alt={`Proof photo for ${result.athleteName}`}
            className="max-h-56 w-full rounded-lg border border-border-subtle bg-background object-contain"
          />
        </a>
      ) : (
        <p className="mt-3 rounded-lg border border-dashed border-border-subtle p-3 text-center text-xs text-muted-2">
          No proof photo attached to this result.
        </p>
      )}

      <div className="mt-3">
        <p className="text-[10px] font-bold uppercase tracking-wide text-muted-2">Reasons</p>
        <ul className="mt-1.5 space-y-1">
          {reasonCounts(result.flags).map(([reason, count]) => (
            <li key={reason} className="flex items-center justify-between text-xs">
              <span className="text-foreground-secondary">{reason}</span>
              <span className="font-semibold text-muted-2">×{count}</span>
            </li>
          ))}
        </ul>
        {notes.length > 0 && (
          <ul className="mt-2 space-y-1.5">
            {notes.map((f) => (
              <li key={f.reporterEmail} className="rounded-lg bg-background px-2.5 py-2 text-xs text-muted">
                &ldquo;{f.note}&rdquo;
                <span className="mt-0.5 block text-[10px] text-muted-3">— {f.reporterEmail}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {error && <p className="mt-2 text-xs text-rival-red">{error}</p>}

      <div className="mt-3 flex gap-2">
        <button
          type="button"
          disabled={pending !== null}
          onClick={() => decide("valid")}
          className="min-h-11 flex-1 rounded-full border border-emerald-500/40 bg-emerald-500/10 text-xs font-bold text-emerald-400 transition hover:bg-emerald-500/20 disabled:opacity-50"
        >
          {pending === "valid" ? "Saving…" : "Valid"}
        </button>
        <button
          type="button"
          disabled={pending !== null}
          onClick={() => decide("invalid")}
          className="min-h-11 flex-1 rounded-full bg-rival-red text-xs font-bold text-white transition hover:bg-red-600 disabled:opacity-50"
        >
          {pending === "invalid" ? "Saving…" : "Invalid"}
        </button>
      </div>
      <p className="mt-1.5 text-center text-[10px] text-muted-3">
        Valid keeps the result and clears its flags. Invalid removes it from the leaderboard.
      </p>
    </div>
  );
}

export default function AdminFlaggedResults() {
  const { results, loading, error, review } = useFlaggedResults();
  const sorted = [...results].sort((a, b) => b.flags.length - a.flags.length);

  return (
    <div>
      <h1 className="text-xl font-extrabold text-foreground">Flagged Results</h1>
      <p className="mt-1 text-sm text-muted-2">Challenge results members have flagged for review.</p>

      <div className="mt-4 space-y-3">
        {loading && <p className="rounded-xl border border-border-subtle bg-surface p-4 text-sm text-muted-2">Loading…</p>}
        {!loading && error && (
          <p className="rounded-xl border border-border-subtle bg-surface p-4 text-sm text-rival-red">{error}</p>
        )}
        {!loading && !error && sorted.length === 0 && (
          <p className="rounded-xl border border-border-subtle bg-surface p-4 text-sm text-muted-2">
            No flagged results right now.
          </p>
        )}
        {sorted.map((r) => (
          <FlaggedResultCard key={r.key} result={r} onReview={review} />
        ))}
      </div>
    </div>
  );
}
