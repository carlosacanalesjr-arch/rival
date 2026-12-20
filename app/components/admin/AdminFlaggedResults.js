"use client";

import { useState } from "react";
import { useFlaggedResults, usePenaltyHistory } from "@/app/lib/challengeFlags";
import ProofDetails from "@/app/components/disputes/ProofDetails";
import { LogGrid } from "@/app/components/disputes/Evidence";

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

function FlaggedResultCard({ result, priorPenalties, onReview }) {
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
          <p className="flex items-center gap-2 truncate text-sm font-bold text-foreground">
            {result.athleteName || "Unknown athlete"}
            {!result.userId && (
              <span className="rounded-full bg-surface-raised px-1.5 py-px text-[10px] font-semibold text-muted-2">Sample athlete</span>
            )}
            {priorPenalties > 0 && (
              <span className="rounded-full bg-amber-500/15 px-1.5 py-px text-[10px] font-bold text-amber-500">
                {priorPenalties} prior penalt{priorPenalties === 1 ? "y" : "ies"}
              </span>
            )}
          </p>
          <p className="truncate text-xs text-muted">{result.challengeTitle || result.challengeId}</p>
          <p className="mt-1 text-sm font-extrabold text-foreground">
            {result.scoreText || (
              <>
                {result.score?.toLocaleString?.() ?? result.score}
                <span className="ml-1 text-[10px] font-normal text-muted-2">{result.unit}</span>
              </>
            )}
          </p>
          <ProofDetails item={result} video={Boolean(result.videoPath)} />
        </div>
      </div>

      {result.runs?.length > 0 ? (
        <div className="mt-3">
          <p className="text-[10px] font-bold uppercase tracking-wide text-muted-2">
            {result.runs.length} logged run{result.runs.length === 1 ? "" : "s"}
          </p>
          <div className="mt-1.5 grid grid-cols-3 gap-2">
            {result.runs.map((run) => (
              <a key={run.photoUrl} href={run.photoUrl} target="_blank" rel="noreferrer" className="block">
                {/* eslint-disable-next-line @next/next/no-img-element -- runtime user upload served by /api/challenges/photo */}
                <img
                  src={run.photoUrl}
                  alt={`Log of ${run.miles.toLocaleString()} ${result.unit || "mi"}`}
                  className="aspect-square w-full rounded-lg border border-border-subtle bg-background object-cover"
                />
                <span className="mt-0.5 block text-center text-[10px] text-muted-2">
                  {run.miles.toLocaleString()} {result.unit || "mi"} · {new Date(run.at).toLocaleDateString()}
                </span>
                <ProofDetails item={run} compact />
              </a>
            ))}
          </div>
        </div>
      ) : result.logs?.length > 0 ? (
        <div className="mt-1">
          <LogGrid logs={result.logs} unit={result.unit} />
        </div>
      ) : result.videoPath || result.videoExpired ? (
        result.videoUrl ? (
          <video
            src={result.videoUrl}
            controls
            playsInline
            preload="metadata"
            className="mt-3 max-h-72 w-full rounded-lg border border-border-subtle bg-black"
          />
        ) : (
          <p className="mt-3 rounded-lg border border-dashed border-border-subtle p-3 text-center text-xs text-muted-2">
            {result.videoExpired ? "Video expired." : "Video unavailable."}
          </p>
        )
      ) : result.photoUrl ? (
        <a href={result.photoUrl} target="_blank" rel="noreferrer" className="mt-3 block">
          {/* eslint-disable-next-line @next/next/no-img-element -- runtime user upload served by /api/challenges/photo */}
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
            {notes.map((f, i) => (
              <li key={`${f.reporterEmail || "auto"}-${i}`} className="rounded-lg bg-background px-2.5 py-2 text-xs text-muted">
                &ldquo;{f.note}&rdquo;
                <span className="mt-0.5 block text-[10px] text-muted-3">— {f.automatic ? "Automatic check" : f.reporterEmail}</span>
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
        Valid keeps the result and clears its flags. Invalid removes it from the leaderboard
        {result.userId ? ", removes every point they earned from this challenge, and deducts 1 penalty point." : "."}
      </p>
    </div>
  );
}

function PenaltyHistory({ history }) {
  if (history.length === 0) {
    return (
      <p className="rounded-xl border border-border-subtle bg-surface p-4 text-sm text-muted-2">No penalties on record.</p>
    );
  }
  return (
    <ul className="divide-y divide-border-subtle overflow-hidden rounded-xl border border-border-subtle bg-surface">
      {history.map((h) => (
        <li key={h.userId} className="p-3">
          <details>
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2">
              <span className="min-w-0">
                <span className="block truncate text-sm font-bold text-foreground">{h.name}</span>
                <span className="block truncate text-[11px] text-muted-2">{h.email}</span>
              </span>
              <span
                className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  h.count >= 3 ? "bg-rival-red/15 text-rival-red" : h.count === 2 ? "bg-amber-500/15 text-amber-500" : "bg-surface-raised text-foreground-secondary"
                }`}
              >
                {h.count} penalt{h.count === 1 ? "y" : "ies"}
              </span>
            </summary>
            <ul className="mt-2 space-y-1.5">
              {[...h.items].reverse().map((item) => (
                <li key={`${item.challengeId}-${item.at}`} className="rounded-lg bg-background px-2.5 py-2 text-xs">
                  <p className="font-semibold text-foreground-secondary">
                    {item.challengeTitle} · {item.score?.toLocaleString?.() ?? item.score} {item.unit}
                  </p>
                  <p className="mt-0.5 text-muted-2">
                    {formatTimestamp(item.at)} · −{item.pointsActuallyDeducted} pts ({item.pointsRemoved} earned + {item.penalty} penalty)
                    · total after: {item.totalAfter}
                  </p>
                </li>
              ))}
            </ul>
          </details>
        </li>
      ))}
    </ul>
  );
}

export default function AdminFlaggedResults() {
  const { results, loading, error, review } = useFlaggedResults();
  const [reviewCount, setReviewCount] = useState(0);
  const penaltyHistory = usePenaltyHistory(reviewCount);
  const penaltiesByUser = new Map(penaltyHistory.map((h) => [h.userId, h.count]));
  const sorted = [...results].sort((a, b) => b.flags.length - a.flags.length);

  const handleReview = async (key, decision) => {
    const result = await review(key, decision);
    if (result.ok && decision === "invalid") setReviewCount((n) => n + 1);
    return result;
  };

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
          <FlaggedResultCard
            key={r.key}
            result={r}
            priorPenalties={r.userId ? penaltiesByUser.get(r.userId) ?? 0 : 0}
            onReview={handleReview}
          />
        ))}
      </div>

      <h2 className="mt-8 text-base font-extrabold text-foreground">Penalty History</h2>
      <p className="mt-1 text-sm text-muted-2">Members with results marked invalid, most penalties first.</p>
      <div className="mt-3">
        <PenaltyHistory history={penaltyHistory} />
      </div>
    </div>
  );
}
