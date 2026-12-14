"use client";

import { useState } from "react";
import { AlertIcon, CheckIcon } from "@/app/components/CategoryIcon";
import { appealDispute, fileDispute, formatDeadline } from "@/app/lib/disputesClient";
import { DISPUTE_STAKE_POINTS, JUDGE_COUNT, MAX_REASON_LENGTH, UPHELD } from "@/app/lib/challengeDisputes";

// The challenge page's dispute pieces (rules in app/lib/challengeDisputes.js).

function Sheet({ labelledBy, onClose, children }) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby={labelledBy}
      onClick={onClose}
    >
      <div className="w-full max-w-sm rounded-2xl border border-border-subtle bg-surface p-5" onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>
  );
}

function ReasonField({ id, value, onChange, placeholder }) {
  return (
    <>
      <textarea
        id={id}
        rows={3}
        maxLength={MAX_REASON_LENGTH}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="mt-1.5 w-full resize-none rounded-xl border border-border-subtle bg-background px-3 py-2.5 text-sm text-foreground placeholder:text-muted-3 focus:border-rival-red focus:outline-none"
      />
      <p className="text-right text-label text-muted-3">
        {value.length}/{MAX_REASON_LENGTH}
      </p>
    </>
  );
}

// Dispute one result: a short reason, with the stake spelled out.
export function DisputeModal({ challenge, entry, onClose, onFiled }) {
  const [reason, setReason] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null);

  const submit = async (e) => {
    e.preventDefault();
    setSending(true);
    setError(null);
    const result = await fileDispute(challenge.id, entry.id, reason);
    setSending(false);
    if (!result.ok) return setError(result.error);
    onFiled(result);
  };

  return (
    <Sheet labelledBy="dispute-title" onClose={onClose}>
      <form onSubmit={submit}>
        <h3 id="dispute-title" className="text-base font-bold text-foreground">
          Dispute this result?
        </h3>
        <p className="mt-1 text-xs text-muted-2">
          {entry.name} · {entry.score.toLocaleString()} {challenge.unit}
        </p>
        <p className="mt-3 text-sm text-muted">
          {JUDGE_COUNT} members who finished this challenge will look at the evidence and vote. They won&apos;t see
          who filed it. You can dispute one result per challenge.
        </p>
        <label htmlFor="dispute-reason" className="mt-4 block text-xs font-medium text-muted">
          Reason
        </label>
        <ReasonField id="dispute-reason" value={reason} onChange={setReason} placeholder="What doesn't look right?" />
        <p className="mt-2 flex items-start gap-1.5 rounded-xl bg-amber-500/10 px-3 py-2 text-meta text-amber-400">
          <AlertIcon size={12} className="mt-px shrink-0" />
          If the judges reject your dispute, you lose {DISPUTE_STAKE_POINTS} points. If they uphold it, you lose nothing.
        </p>
        {error && <p className="mt-2 text-xs text-rival-red">{error}</p>}
        <div className="mt-4 flex gap-2">
          <button type="button" onClick={onClose} className="btn btn-secondary flex-1">
            Cancel
          </button>
          <button type="submit" disabled={sending || reason.trim().length < 5} className="btn btn-primary flex-1">
            {sending ? "Sending…" : "Dispute"}
          </button>
        </div>
      </form>
    </Sheet>
  );
}

function AppealModal({ dispute, onClose, onAppealed }) {
  const [reason, setReason] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    setSending(true);
    setError(null);
    const result = await appealDispute(dispute.id, reason);
    setSending(false);
    if (!result.ok) return setError(result.error);
    onAppealed();
  };
  return (
    <Sheet labelledBy="appeal-title" onClose={onClose}>
      <form onSubmit={submit}>
        <h3 id="appeal-title" className="text-base font-bold text-foreground">
          Appeal the decision?
        </h3>
        <p className="mt-2 text-sm text-muted">An admin reviews the evidence and makes the final call, which replaces the judges&apos; vote.</p>
        <label htmlFor="appeal-reason" className="mt-4 block text-xs font-medium text-muted">
          Why should it be looked at again?
        </label>
        <ReasonField id="appeal-reason" value={reason} onChange={setReason} placeholder="Explain briefly" />
        {error && <p className="mt-2 text-xs text-rival-red">{error}</p>}
        <div className="mt-4 flex gap-2">
          <button type="button" onClick={onClose} className="btn btn-secondary flex-1">
            Cancel
          </button>
          <button type="submit" disabled={sending || reason.trim().length < 5} className="btn btn-primary flex-1">
            {sending ? "Sending…" : "Appeal"}
          </button>
        </div>
      </form>
    </Sheet>
  );
}

// One line describing where a dispute is, from the point of view of `d.side`.
function statusLine(d) {
  if (d.status === "judging") {
    return d.side === "requester"
      ? `Your dispute of ${d.accusedName}'s result is with the judges (${d.votesIn}/${JUDGE_COUNT} votes in).`
      : "A member disputed your result. Other finishers are reviewing your evidence.";
  }
  if (d.status === "decided") {
    const upheld = d.decision === UPHELD;
    const line =
      d.side === "requester"
        ? upheld
          ? `The judges upheld your dispute of ${d.accusedName}'s result.`
          : `The judges rejected your dispute. If it stands you lose ${DISPUTE_STAKE_POINTS} points.`
        : upheld
          ? "The judges found your result not valid. It's hidden from the leaderboard for now."
          : "The judges found your result valid.";
    return d.canAppeal ? `${line} Either side can appeal until ${formatDeadline(d.appealDeadline)}.` : line;
  }
  if (d.status === "admin") return d.appealed ? "Appealed: an admin is making the final call." : "An admin is reviewing this dispute.";
  if (d.final) {
    const upheld = d.final.outcome === UPHELD;
    return d.side === "requester"
      ? upheld
        ? "Dispute upheld: that result was removed. You didn't lose any points."
        : `Dispute rejected: the result stands, and you lost ${DISPUTE_STAKE_POINTS} points.`
      : upheld
        ? "Your result was found not valid and removed, with the points from this challenge plus 1."
        : "Your result was found valid and stays on the leaderboard.";
  }
  return null;
}

// After a challenge ends: the dispute window, and any dispute the member filed or is part of.
export function DisputePanel({ view, onChanged }) {
  const [appealing, setAppealing] = useState(null);
  if (!view) return null;
  const items = [...(view.mine ? [view.mine] : []), ...view.againstMe];
  const windowOpen = view.window?.open;
  if (!windowOpen && items.length === 0) return null;
  return (
    <div className="mx-4 mt-4 space-y-2 rounded-2xl border border-border-subtle bg-surface p-4">
      {windowOpen && (
        <p className="text-meta text-muted">
          Placement points are pending until {formatDeadline(view.window.closesAt)}.{" "}
          {view.canDispute
            ? "You finished, so you can dispute one result below if something looks wrong."
            : "Members who finished can dispute a result until then."}
        </p>
      )}
      {items.map((d) => (
        <div key={`${d.id}-${d.side}`} className="rounded-xl bg-background px-3 py-2.5">
          <p className="flex items-start gap-1.5 text-meta text-foreground-secondary">
            {d.final ? <CheckIcon size={12} className="mt-0.5 shrink-0 text-rival-red" /> : <AlertIcon size={12} className="mt-0.5 shrink-0 text-amber-400" />}
            <span>{statusLine(d)}</span>
          </p>
          {d.canAppeal && !d.appealed && (
            <button onClick={() => setAppealing(d)} className="btn btn-sm btn-secondary mt-2">
              Appeal
            </button>
          )}
        </div>
      ))}
      {appealing && (
        <AppealModal
          dispute={appealing}
          onClose={() => setAppealing(null)}
          onAppealed={() => {
            setAppealing(null);
            onChanged();
          }}
        />
      )}
    </div>
  );
}
