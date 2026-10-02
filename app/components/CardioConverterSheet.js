"use client";

import { useMemo, useState } from "react";
import { useAuth } from "@/app/lib/AuthContext";
import { useCardioConversions } from "@/app/lib/CardioConversionsContext";
import { convertToAll, findRow } from "@/app/lib/cardioConversions";

const UNIT_LABEL = { meters: "m", calories: "cal", reps: "reps" };

function CloseIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M18 6 6 18M6 6l12 12" strokeLinecap="round" />
    </svg>
  );
}

// Two entry points open this same sheet (see TrainingFlow.js): the per-exercise "Swap" button
// passes initialExerciseName/initialAmount/initialUnit pre-filled from the day's prescription
// and an onLogSubstitution callback so a chosen alternative can be saved as what was actually
// done; the header ⇄ icon opens it blank, lookup-only, with no log action at all.
export default function CardioConverterSheet({
  onClose,
  initialExerciseName,
  initialAmount,
  initialUnit,
  onLogSubstitution,
}) {
  const { user } = useAuth();
  const { exercises, loading, error } = useCardioConversions();
  const [mode, setMode] = useState("amount"); // "amount" | "time"
  const [selectedId, setSelectedId] = useState(null);
  const [amountInput, setAmountInput] = useState(initialAmount != null ? String(initialAmount) : "");
  const [timeInput, setTimeInput] = useState("");
  const [sexChoice, setSexChoice] = useState(user?.sex || null);
  const [loggedId, setLoggedId] = useState(null);

  // Derived at render time rather than synced via an effect: the row matching what was
  // prescribed, resolved once the real exercise list has loaded (initialUnit alone isn't
  // enough to pick it, since Row/SkiErg have two rows, one per unit). `selectedId` stays null
  // until the athlete explicitly picks something, at which point it overrides this default.
  const defaultMatch = useMemo(
    () => (initialExerciseName && initialUnit ? findRow(exercises, initialExerciseName, initialUnit) : null),
    [initialExerciseName, initialUnit, exercises]
  );
  const effectiveSelectedId = selectedId || defaultMatch?.id || null;

  const selectedRow = useMemo(
    () => exercises.find((e) => e.id === effectiveSelectedId) || null,
    [exercises, effectiveSelectedId]
  );
  const amount = parseFloat(amountInput);
  const hasAmount = amountInput.trim().length > 0 && !Number.isNaN(amount) && amount > 0;

  // When the athlete's own profile sex is unknown, show both male and female columns rather
  // than guessing — sexChoice stays null and the UI renders two value columns instead of one.
  const needsBothColumns = !sexChoice;

  const resultsFor = (sex) =>
    selectedRow && hasAmount ? convertToAll({ exercises, sourceRow: selectedRow, amount, sex }) : [];
  const maleResults = resultsFor("male");
  const femaleResults = resultsFor("female");
  const singleResults = sexChoice ? resultsFor(sexChoice) : [];

  // "Match time" mode doesn't go through the ratio table at all — per the spec, the same
  // time domain on any cardio piece is just restated across every exercise, since time-based
  // equivalence isn't about distance/cal/rep ratios.
  const timeNames = useMemo(() => {
    const seen = new Set();
    const names = [];
    for (const row of exercises) {
      if (!seen.has(row.name)) {
        seen.add(row.name);
        names.push(row.name);
      }
    }
    return names;
  }, [exercises]);

  const handleLog = (row, value) => {
    if (!onLogSubstitution) return;
    onLogSubstitution({ exerciseName: row.name, amount: value, unit: row.unit });
    setLoggedId(row.id);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center">
      <div className="flex max-h-[85vh] w-full max-w-md flex-col rounded-t-2xl border border-border-subtle bg-surface p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:rounded-2xl sm:pb-5">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-foreground">Cardio Converter</h3>
          <button onClick={onClose} aria-label="Close" className="flex h-11 w-11 items-center justify-center text-muted hover:text-foreground">
            <CloseIcon />
          </button>
        </div>

        <div className="mt-3 flex gap-2">
          {[
            { key: "amount", label: "Amount" },
            { key: "time", label: "Match time" },
          ].map((opt) => (
            <button
              key={opt.key}
              type="button"
              onClick={() => setMode(opt.key)}
              aria-pressed={mode === opt.key}
              className={`min-h-9 flex-1 rounded-full border text-xs font-bold transition ${
                mode === opt.key
                  ? "border-rival-red bg-rival-red/15 text-rival-red"
                  : "border-border-subtle text-muted hover:border-border-strong"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="mt-4 flex-1 overflow-y-auto">
          {loading ? (
            <p className="text-sm text-muted-2">Loading exercises…</p>
          ) : error ? (
            <p className="text-sm text-red-500">Couldn&apos;t load the converter right now.</p>
          ) : mode === "amount" ? (
            <>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted-2">Exercise</label>
              <select
                value={effectiveSelectedId || ""}
                onChange={(e) => setSelectedId(e.target.value || null)}
                className="w-full rounded-xl border border-border-subtle bg-background px-3.5 py-3 text-sm text-foreground focus:border-rival-red focus:outline-none"
              >
                <option value="" disabled>
                  Pick an exercise…
                </option>
                {exercises.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.name} — {UNIT_LABEL[row.unit]}
                  </option>
                ))}
              </select>

              <label className="mb-1.5 mt-4 block text-xs font-semibold uppercase tracking-wide text-muted-2">
                Amount{selectedRow ? ` (${UNIT_LABEL[selectedRow.unit]})` : ""}
              </label>
              <input
                inputMode="decimal"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder="e.g. 1609"
                className="w-full rounded-xl border border-border-subtle bg-background px-3.5 py-3 text-sm text-foreground placeholder:text-muted-3 focus:border-rival-red focus:outline-none"
              />

              {needsBothColumns && (
                <p className="mt-2 text-[11px] text-muted-2">
                  Set your sex in Settings to see one column instead of both.
                </p>
              )}

              {!selectedRow || !hasAmount ? (
                <p className="mt-5 text-sm text-muted-2">Pick an exercise and enter an amount to see equivalents.</p>
              ) : needsBothColumns ? (
                <div className="mt-5 grid grid-cols-2 gap-3">
                  <ResultColumn title="Male" results={maleResults} onLog={onLogSubstitution ? handleLog : null} loggedId={loggedId} />
                  <ResultColumn title="Female" results={femaleResults} onLog={onLogSubstitution ? handleLog : null} loggedId={loggedId} />
                </div>
              ) : (
                <ul className="mt-5 space-y-2">
                  {singleResults.map(({ row, value }) => (
                    <ResultRow key={row.id} row={row} value={value} onLog={onLogSubstitution ? handleLog : null} logged={loggedId === row.id} />
                  ))}
                </ul>
              )}
            </>
          ) : (
            <>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted-2">Time</label>
              <input
                value={timeInput}
                onChange={(e) => setTimeInput(e.target.value)}
                placeholder="e.g. 8 min"
                className="w-full rounded-xl border border-border-subtle bg-background px-3.5 py-3 text-sm text-foreground placeholder:text-muted-3 focus:border-rival-red focus:outline-none"
              />
              {timeInput.trim() ? (
                <>
                  <p className="mt-5 text-sm font-semibold text-foreground">Do the same time on any of these:</p>
                  <ul className="mt-2 space-y-2">
                    {timeNames.map((name) => (
                      <li
                        key={name}
                        className="flex items-center justify-between rounded-xl border border-border-subtle bg-background px-3.5 py-3"
                      >
                        <span className="text-sm font-semibold text-foreground">{name}</span>
                        <span className="text-sm font-bold text-foreground">{timeInput.trim()}</span>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <p className="mt-5 text-sm text-muted-2">Enter a time to see it restated across every cardio piece.</p>
              )}
            </>
          )}
        </div>

        {!sexChoice && mode === "amount" && (
          <div className="mt-3 flex gap-2 border-t border-border-subtle pt-3">
            <span className="self-center text-xs text-muted-2">Preview as:</span>
            <button
              type="button"
              onClick={() => setSexChoice("male")}
              className="rounded-full border border-border-subtle px-3 py-1.5 text-xs font-semibold text-muted hover:border-border-strong"
            >
              Male
            </button>
            <button
              type="button"
              onClick={() => setSexChoice("female")}
              className="rounded-full border border-border-subtle px-3 py-1.5 text-xs font-semibold text-muted hover:border-border-strong"
            >
              Female
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function ResultColumn({ title, results, onLog, loggedId }) {
  return (
    <div>
      <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-muted-2">{title}</p>
      <ul className="space-y-2">
        {results.map(({ row, value }) => (
          <ResultRow key={row.id} row={row} value={value} onLog={onLog} logged={loggedId === row.id} compact />
        ))}
      </ul>
    </div>
  );
}

function ResultRow({ row, value, onLog, logged, compact }) {
  return (
    <li
      className={`flex items-center justify-between rounded-xl border border-border-subtle bg-background ${
        compact ? "px-2.5 py-2" : "px-3.5 py-3"
      }`}
    >
      <span className={`font-semibold text-foreground ${compact ? "text-xs" : "text-sm"}`}>{row.name}</span>
      <div className="flex items-center gap-2">
        <span className={`font-bold text-foreground ${compact ? "text-xs" : "text-sm"}`}>
          {value} {UNIT_LABEL[row.unit]}
        </span>
        {onLog && (
          <button
            type="button"
            onClick={() => onLog(row, value)}
            disabled={logged}
            className="shrink-0 rounded-full bg-rival-red px-2.5 py-1 text-[11px] font-bold text-white disabled:opacity-40"
          >
            {logged ? "Logged" : "Log this"}
          </button>
        )}
      </div>
    </li>
  );
}
