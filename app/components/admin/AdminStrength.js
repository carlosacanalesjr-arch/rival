"use client";

import { useState } from "react";
import { useAuth } from "@/app/lib/AuthContext";
import { strengthChallenges, isTrainingChallenge, COMPETITIVE_STRENGTH_TEMPLATES, formatDuration } from "@/app/lib/strengthChallenges";
import { resetStrengthPlan, saveStrengthPlan, useAllStrengthPlans, useStrengthReviews } from "@/app/lib/strengthClient";
import { isChallengeCategoryLaunched } from "@/app/lib/challengeCategories";
import { formatTenths } from "@/app/lib/hyroxTests";
import { DIVISION_AWARDS, ageGroupLabel, divisionLabel } from "@/app/lib/leaderboardDivisions";

// /admin/strength: the review queue for competitive Strength challenges (top 3 per challenge,
// approve before placement points are paid) and the plan editor for training challenges.
// Challenge titles, dates and targets are in app/lib/strengthChallenges.js.

const RANK_LABEL = { 1: "1st", 2: "2nd", 3: "3rd" };

function ReviewCard({ item, onDecide }) {
  const [pending, setPending] = useState(null);
  const [error, setError] = useState(null);
  const decide = async (decision) => {
    if (decision === "reject" && !window.confirm(`Reject ${item.name}'s result? They lose every point from this challenge, plus 1.`)) return;
    setPending(decision);
    setError(null);
    const result = await onDecide(item, decision);
    if (!result.ok) setError(result.error);
    setPending(null);
  };
  const approved = item.reviewStatus === "approved";
  return (
    <div className="rounded-xl border border-border-subtle bg-surface p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="rounded-full bg-rival-red/15 px-2 py-0.5 text-[10px] font-bold text-rival-red">
          {RANK_LABEL[item.rank]} place
          {item.perCompetitionDivision ? ` in ${item.competitionDivisionLabel}` : DIVISION_AWARDS ? " in division" : " overall"}
          {!item.perCompetitionDivision && item.competitionDivisionLabel ? ` · ${item.competitionDivisionLabel}` : ""}
          {item.division?.sex ? ` · ${divisionLabel(item.division.sex)}` : ""}
        </span>
        <span
          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
            approved ? "bg-emerald-500/15 text-emerald-400" : "bg-amber-500/15 text-amber-400"
          }`}
        >
          {approved ? "Approved" : "Needs review"}
        </span>
      </div>
      <p className="mt-2 text-sm font-bold text-foreground">
        {item.name} ·{" "}
        {item.scoreText ? item.scoreText : item.scoreFormat === "time"
          ? formatDuration(item.score)
          : item.scoreFormat === "time-tenths"
            ? formatTenths(item.score)
            : item.scoreFormat === "meters"
              ? `${item.score.toLocaleString()} m`
              : `${item.score} ${item.unit || "push-ups"}`}
      </p>
      <p className="text-[11px] text-muted-2">
        {item.challengeTitle} · {item.finalized ? `ended ${item.endDate}` : `ends ${item.endDate}`}
        {item.videoSeconds ? ` · ${Math.round(item.videoSeconds)} sec video` : ""}
      </p>
      {item.lift && (
        <p className="mt-1 text-xs text-muted" data-testid="review-lift">
          Lifted {item.lift.liftKg} kg at {item.lift.bodyweightKg} kg bodyweight ({item.lift.sex === "women" ? "women's" : "men's"} Sinclair). Check the plates in the video.
        </p>
      )}
      {item.photoOnly ? null : item.videoUrl ? (
        <video src={item.videoUrl} controls playsInline preload="metadata" className="mt-3 max-h-72 w-full rounded-lg border border-border-subtle bg-black" />
      ) : (
        <p className="mt-3 rounded-lg border border-dashed border-border-subtle p-3 text-center text-xs text-muted-2">{item.videoExpired ? "Video expired." : "Video unavailable."}</p>
      )}
      {/* HYROX machine tests: the code to look for in the video, the monitor photo, duplicate checks. */}
      {item.proofCode && (
        <p className="mt-2 text-xs text-muted">
          Code to look for in the video:{" "}
          <span className="font-mono text-sm font-bold tracking-widest text-foreground">{item.proofCode}</span>
          {item.proofCodeIssuedAt && <span className="text-muted-3"> · issued {new Date(item.proofCodeIssuedAt).toLocaleString()}</span>}
          {item.division?.ageGroup && <span className="text-muted-3"> · {ageGroupLabel(item.division.ageGroup)}</span>}
        </p>
      )}
      {item.photoUrl && (
        <a href={item.photoUrl} target="_blank" rel="noreferrer" className="mt-2 block">
          {/* eslint-disable-next-line @next/next/no-img-element -- runtime user upload served by /api/challenges/photo */}
          <img src={item.photoUrl} alt={item.photoOnly ? "Proof photo" : "Monitor photo"} className="max-h-48 w-full rounded-lg border border-border-subtle bg-background object-contain" />
        </a>
      )}
      {item.duplicateMedia?.length > 0 && (
        <ul className="mt-2 space-y-1 rounded-lg border border-amber-400/40 bg-amber-400/10 p-2 text-[11px] text-amber-300">
          {item.duplicateMedia.map((d) => (
            <li key={`${d.challengeId}:${d.userId}:${d.media}`}>
              Duplicate {d.media}: {d.match} as member {d.userId.slice(0, 8)}&apos;s result in {d.challengeId}.
            </li>
          ))}
        </ul>
      )}
      {error && <p className="mt-2 text-xs text-rival-red">{error}</p>}
      {!approved && (
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            disabled={pending !== null}
            onClick={() => decide("approve")}
            className="min-h-11 flex-1 rounded-full border border-emerald-500/40 bg-emerald-500/10 text-xs font-bold text-emerald-400 transition hover:bg-emerald-500/20 disabled:opacity-50"
          >
            {pending === "approve" ? "Saving…" : "Approve"}
          </button>
          <button
            type="button"
            disabled={pending !== null}
            onClick={() => decide("reject")}
            className="min-h-11 flex-1 rounded-full bg-rival-red text-xs font-bold text-white transition hover:bg-red-600 disabled:opacity-50"
          >
            {pending === "reject" ? "Saving…" : "Reject"}
          </button>
        </div>
      )}
      <p className="mt-1.5 text-center text-[10px] text-muted-3">
        {approved
          ? item.finalized
            ? "Placement points paid."
            : "Placement points are paid when the challenge ends, if this result is still in the top 3."
          : "Approve to pay placement points. Reject marks it invalid: every point from this challenge removed, plus 1, and the next result moves up for review."}
      </p>
    </div>
  );
}

function ReviewQueue() {
  const { items, loading, error, decide } = useStrengthReviews();
  const waiting = items.filter((i) => i.reviewStatus !== "approved").length;
  return (
    <section>
      <h2 className="text-base font-extrabold text-foreground">Review Queue</h2>
      <p className="mt-1 text-sm text-muted-2">
        The current top 3 overall in each competitive challenge. {waiting > 0 ? `${waiting} waiting.` : ""}
      </p>
      <div className="mt-3 space-y-3">
        {loading && <p className="rounded-xl border border-border-subtle bg-surface p-4 text-sm text-muted-2">Loading…</p>}
        {!loading && error && <p className="rounded-xl border border-border-subtle bg-surface p-4 text-sm text-rival-red">{error}</p>}
        {!loading && !error && items.length === 0 && (
          <p className="rounded-xl border border-border-subtle bg-surface p-4 text-sm text-muted-2">No results to review yet.</p>
        )}
        {items.map((item) => (
          <ReviewCard key={`${item.challengeId}:${item.userId}`} item={item} onDecide={decide} />
        ))}
      </div>
    </section>
  );
}

const inputClass =
  "w-full rounded-lg border border-border-subtle bg-background px-2 py-1.5 text-xs text-foreground placeholder:text-muted-3 focus:border-rival-red focus:outline-none";

function PlanEditor({ challenge, plan, disabled, onSaved }) {
  const { user } = useAuth();
  const [steps, setSteps] = useState(plan.steps.length ? plan.steps : [{ name: "", sets: "", reps: "", rest: "" }]);
  const [notes, setNotes] = useState(plan.notes || "");
  const [status, setStatus] = useState(null); // null | "saving" | "saved" | error text

  const update = (i, field, value) => setSteps((prev) => prev.map((s, j) => (j === i ? { ...s, [field]: value } : s)));

  const save = async () => {
    setStatus("saving");
    const result = await saveStrengthPlan(challenge.id, { steps, notes }, user?.email);
    setStatus(result.ok ? "saved" : result.error);
    if (result.ok) onSaved();
  };

  const reset = async () => {
    if (!window.confirm("Go back to the default plan from the code?")) return;
    setStatus("saving");
    const result = await resetStrengthPlan(challenge.id);
    if (result.ok) {
      setSteps(challenge.plan.steps);
      setNotes(challenge.plan.notes || "");
      setStatus("saved");
      onSaved();
    } else setStatus(result.error);
  };

  return (
    <div className="rounded-xl border border-border-subtle bg-surface p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-bold text-foreground">{challenge.title}</p>
        <span className="shrink-0 text-[10px] font-semibold text-muted-2">{plan.custom ? "Edited" : "Default"}</span>
      </div>
      <p className="text-[11px] text-muted-2">
        {challenge.startDate} – {challenge.endDate} · {challenge.goal}
      </p>

      <div className="mt-3 space-y-2">
        <div className="grid grid-cols-[1fr_3.5rem_3.5rem_4rem_1.5rem] gap-1.5 text-[10px] font-bold uppercase text-muted-2">
          <span>Exercise</span>
          <span>Sets</span>
          <span>Reps</span>
          <span>Rest</span>
          <span />
        </div>
        {steps.map((step, i) => (
          <div key={i} className="grid grid-cols-[1fr_3.5rem_3.5rem_4rem_1.5rem] items-center gap-1.5">
            <input aria-label="Exercise" value={step.name} onChange={(e) => update(i, "name", e.target.value)} className={inputClass} disabled={disabled} />
            <input aria-label="Sets" value={step.sets} onChange={(e) => update(i, "sets", e.target.value)} className={inputClass} disabled={disabled} />
            <input aria-label="Reps" value={step.reps} onChange={(e) => update(i, "reps", e.target.value)} className={inputClass} disabled={disabled} />
            <input aria-label="Rest" value={step.rest} onChange={(e) => update(i, "rest", e.target.value)} className={inputClass} disabled={disabled} />
            <button
              type="button"
              aria-label="Remove row"
              disabled={disabled}
              onClick={() => setSteps((prev) => prev.filter((_, j) => j !== i))}
              className="text-muted-2 hover:text-rival-red disabled:opacity-40"
            >
              ×
            </button>
          </div>
        ))}
        <button
          type="button"
          disabled={disabled || steps.length >= 20}
          onClick={() => setSteps((prev) => [...prev, { name: "", sets: "", reps: "", rest: "" }])}
          className="text-xs font-semibold text-rival-red disabled:opacity-40"
        >
          + Add row
        </button>
        <textarea
          aria-label="Notes"
          rows={2}
          maxLength={1000}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Notes (optional)"
          disabled={disabled}
          className={`${inputClass} resize-none`}
        />
      </div>

      <div className="mt-3 flex items-center gap-2">
        <button type="button" onClick={save} disabled={disabled || status === "saving"} className="btn btn-primary btn-sm flex-1">
          {status === "saving" ? "Saving…" : "Save plan"}
        </button>
        {plan.custom && (
          <button type="button" onClick={reset} disabled={disabled || status === "saving"} className="btn btn-secondary btn-sm">
            Reset to default
          </button>
        )}
      </div>
      {status === "saved" && <p className="mt-1.5 text-xs text-emerald-400">Saved. Members see it right away.</p>}
      {status && status !== "saving" && status !== "saved" && <p className="mt-1.5 text-xs text-rival-red">{status}</p>}
    </div>
  );
}

function PlanEditors() {
  const { loading, missingTable, error, planFor, reload } = useAllStrengthPlans();
  const training = strengthChallenges.filter(isTrainingChallenge);
  return (
    <section>
      <h2 className="text-base font-extrabold text-foreground">Training Plans</h2>
      <p className="mt-1 text-sm text-muted-2">The sets / reps / rest members see on each training challenge.</p>
      {missingTable && (
        <p className="mt-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs font-semibold text-amber-400">
          Run supabase/migrations/20261217000000_strength_challenges.sql in the Supabase SQL Editor to save plans. Until
          then members see the default plans below.
        </p>
      )}
      {error && <p className="mt-3 text-sm text-rival-red">{error}</p>}
      <div className="mt-3 space-y-3">
        {loading ? (
          <p className="rounded-xl border border-border-subtle bg-surface p-4 text-sm text-muted-2">Loading…</p>
        ) : (
          training.map((c) => {
            const plan = planFor(c);
            return (
              <PlanEditor
                key={`${c.id}:${plan.updatedAt || "default"}`}
                challenge={c}
                plan={plan}
                disabled={missingTable}
                onSaved={reload}
              />
            );
          })
        )}
      </div>
    </section>
  );
}

export default function AdminStrength() {
  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-xl font-extrabold text-foreground">Strength Challenges</h1>
        <p className="mt-1 text-sm text-muted-2">
          {strengthChallenges.length} training · {COMPETITIVE_STRENGTH_TEMPLATES.length} competitive every month ·{" "}
          {isChallengeCategoryLaunched("Strength") ? "live for members" : "Coming Soon for members"}. Titles, dates and
          targets are in app/lib/strengthChallenges.js.
        </p>
      </div>
      <ReviewQueue />
      <PlanEditors />
    </div>
  );
}
