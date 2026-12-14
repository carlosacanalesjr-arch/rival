"use client";

import { useEffect, useState } from "react";
import Evidence from "@/app/components/disputes/Evidence";
import { useAuth } from "@/app/lib/AuthContext";
import { isDisputeAdminEmail } from "@/app/lib/trainerAccess";
import { decideDispute, formatDeadline, loadAdminDisputes } from "@/app/lib/disputesClient";
import { DISPUTE_STAKE_POINTS, REJECTED, UPHELD } from "@/app/lib/challengeDisputes";

// The dispute queue (app/lib/challengeDisputes.js): appeals, and disputes there weren't enough
// judges for, need a final decision, which replaces the judges' vote. Below them, recent disputes
// for reference. Only DISPUTE_ADMIN_EMAILS (trainerAccess.js) can open it; the API checks too.

const STATUS_LABELS = {
  judging: "Judges voting",
  decided: "Decided · appeal window open",
  admin: "Needs your decision",
  closed: "Closed",
};

function DisputeCard({ d, onDecided }) {
  const [pending, setPending] = useState(null);
  const [error, setError] = useState(null);
  const decide = async (outcome) => {
    const label = outcome === UPHELD ? "uphold it (remove the result)" : `reject it (requester loses ${DISPUTE_STAKE_POINTS} pts)`;
    if (!window.confirm(`Final decision: ${label}?`)) return;
    setPending(outcome);
    setError(null);
    const result = await decideDispute(d.id, outcome);
    setPending(null);
    if (!result.ok) return setError(result.error);
    onDecided();
  };
  const needsMe = d.status === "admin";
  return (
    <div className={`rounded-xl border p-3 ${needsMe ? "border-amber-500/40 bg-amber-500/5" : "border-border-subtle bg-surface"}`}>
      <div className="flex items-center justify-between gap-2">
        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${needsMe ? "bg-amber-500/15 text-amber-500" : "bg-surface-raised text-muted-2"}`}>
          {STATUS_LABELS[d.status] || d.status}
        </span>
        <span className="text-[11px] text-muted-2">{new Date(d.createdAt).toLocaleString()}</span>
      </div>
      <p className="mt-2 truncate text-xs text-muted">{d.challengeTitle}</p>
      <p className="mt-1 text-sm text-foreground">
        <span className="font-bold">{d.requesterName}</span> disputed <span className="font-bold">{d.accusedName}</span>&apos;s result
      </p>
      <p className="mt-2 rounded-lg bg-background px-2.5 py-2 text-xs text-muted">&ldquo;{d.reason}&rdquo;</p>
      <div className="mt-3">
        <Evidence evidence={d.evidence} unit={d.unit} />
      </div>
      <p className="mt-3 text-xs text-muted-2">
        Judges: {d.votes.notValid} not valid · {d.votes.valid} valid
        {d.decision ? ` · vote ${d.decision}` : ""}
        {d.status === "decided" && d.appealDeadline ? ` · appeal window until ${formatDeadline(d.appealDeadline)}` : ""}
      </p>
      {d.adminReason && <p className="mt-1 text-xs font-semibold text-amber-500">{d.adminReason}</p>}
      {d.appeal && (
        <p className="mt-1 text-xs text-foreground-secondary">
          Appealed by the {d.appeal.by === "requester" ? `requester (${d.requesterName})` : `accused (${d.accusedName})`}
          {d.appeal.reason ? `: “${d.appeal.reason}”` : ""}
        </p>
      )}
      {d.final && (
        <p className="mt-1 text-xs font-semibold text-foreground-secondary">
          Final: {d.final.outcome} by {d.final.by === "admin" ? "you" : "the judges' vote"}
        </p>
      )}
      {error && <p className="mt-2 text-xs text-rival-red">{error}</p>}
      {needsMe && (
        <>
          <div className="mt-3 flex gap-2">
            <button
              disabled={pending !== null}
              onClick={() => decide(REJECTED)}
              className="min-h-11 flex-1 rounded-full border border-emerald-500/40 bg-emerald-500/10 text-xs font-bold text-emerald-400 disabled:opacity-50"
            >
              {pending === REJECTED ? "Saving…" : "Result is valid"}
            </button>
            <button
              disabled={pending !== null}
              onClick={() => decide(UPHELD)}
              className="min-h-11 flex-1 rounded-full bg-rival-red text-xs font-bold text-white disabled:opacity-50"
            >
              {pending === UPHELD ? "Saving…" : "Not valid"}
            </button>
          </div>
          <p className="mt-1.5 text-center text-[10px] text-muted-3">
            Your decision is final. Not valid removes the result, its points and 1 more; valid costs the requester{" "}
            {DISPUTE_STAKE_POINTS} points.
          </p>
        </>
      )}
    </div>
  );
}

export default function AdminDisputes() {
  const { user } = useAuth();
  const allowed = isDisputeAdminEmail(user?.email);
  const [state, setState] = useState({ loading: true, disputes: [], error: null });
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!allowed) return;
    let cancelled = false;
    loadAdminDisputes().then((result) => {
      if (!cancelled) setState({ loading: false, disputes: result.ok ? result.disputes : [], error: result.ok ? null : result.error });
    });
    return () => {
      cancelled = true;
    };
  }, [allowed, version]);

  if (!allowed) return <p className="text-sm text-muted-2">This page is only for the dispute admin.</p>;
  const waiting = state.disputes.filter((d) => d.status === "admin");
  const others = state.disputes.filter((d) => d.status !== "admin");
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-extrabold text-foreground">Disputes</h1>
        <p className="mt-1 text-sm text-muted-2">Appeals and disputes without enough judges. Your decision is final.</p>
      </div>
      {state.loading && <p className="text-sm text-muted-2">Loading…</p>}
      {state.error && <p className="text-sm text-rival-red">{state.error}</p>}
      {!state.loading && (
        <section className="space-y-3">
          <h2 className="text-sm font-extrabold text-foreground">Needs your decision ({waiting.length})</h2>
          {waiting.length === 0 ? (
            <p className="rounded-xl border border-border-subtle bg-surface p-4 text-sm text-muted-2">Nothing waiting.</p>
          ) : (
            waiting.map((d) => <DisputeCard key={d.id} d={d} onDecided={() => setVersion((v) => v + 1)} />)
          )}
        </section>
      )}
      {others.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-extrabold text-foreground">Recent</h2>
          {others.map((d) => (
            <DisputeCard key={d.id} d={d} onDecided={() => setVersion((v) => v + 1)} />
          ))}
        </section>
      )}
    </div>
  );
}
