"use client";

import { useState } from "react";
import Link from "next/link";
import ImageSlot from "@/app/components/ImageSlot";
import { usePrograms } from "@/app/lib/ProgramsContext";
import { FLAT_LEVEL_KEY, editableLevelKeys, getWeeksForLevel, levelKeyLabel, levelSetup, parentLevelKey } from "@/app/lib/programsData";
import AdminEditorBar, {
  decodeLevelKey,
  levelHref,
  monthOf,
  useLevelStatus,
  useProgramEdit,
} from "@/app/components/admin/AdminEditorBar";

function initialMonth() {
  if (typeof window === "undefined") return 1;
  return Number(new URLSearchParams(window.location.search).get("month")) || 1;
}

// "Copy from another level" and "use the shared workouts again".
function LevelTools({ program, levelKey, own, onChanged }) {
  const keys = editableLevelKeys(program).filter((k) => k !== levelKey);
  const [from, setFrom] = useState(keys[0] || "");
  const [armed, setArmed] = useState(null); // "copy" | "remove"
  const [message, setMessage] = useState(null);
  const { send, busy } = useProgramEdit(onChanged);
  const label = levelKeyLabel(program, levelKey);
  const parent = parentLevelKey(levelKey);
  const hasOwn = Boolean(own?.[levelKey]);
  const leveledBase = levelSetup(program)?.mode === "leveled" && levelKey !== FLAT_LEVEL_KEY && !levelKey.includes("~");

  const run = async (body, done) => {
    setMessage(null);
    const out = await send(body);
    setArmed(null);
    setMessage(out.error ? { error: out.error } : { ok: done });
  };

  if (!keys.length) return null;
  return (
    <section className="mt-6 rounded-2xl border border-border-subtle bg-surface p-4">
      <p className="text-sm font-bold text-foreground">Copy from another level</p>
      <p className="mt-0.5 text-xs text-muted-2">
        Replaces every week of <b className="text-foreground">{label}</b> with a copy of another level&apos;s workouts, as a
        starting point to adjust. Members on {label} see it right away.
      </p>
      <div className="mt-3 flex gap-2">
        <select
          value={from}
          onChange={(e) => {
            setFrom(e.target.value);
            setArmed(null);
          }}
          data-testid="copy-from"
          className="min-w-0 flex-1 rounded-lg border border-border-subtle bg-background px-2 py-2 text-sm text-foreground"
        >
          {keys.map((k) => (
            <option key={k} value={k}>
              {levelKeyLabel(program, k)}
            </option>
          ))}
        </select>
        <button
          type="button"
          disabled={busy || !from}
          onClick={() =>
            armed === "copy"
              ? run({ action: "copy", programId: program.id, fromKey: from, toKey: levelKey }, `Copied ${levelKeyLabel(program, from)} into ${label}.`)
              : setArmed("copy")
          }
          className={`shrink-0 rounded-full px-4 py-2 text-xs font-bold disabled:opacity-50 ${
            armed === "copy" ? "bg-rival-red text-white" : "border border-rival-red/60 text-rival-red"
          }`}
        >
          {busy && armed === "copy" ? "Copying…" : armed === "copy" ? `Replace ${label}` : "Copy"}
        </button>
      </div>
      {armed === "copy" && (
        <p className="mt-2 text-xs font-semibold text-rival-red">
          This replaces all of {label}&apos;s workouts with {levelKeyLabel(program, from)}&apos;s. Tap “Replace {label}” to
          confirm. You can undo it in Admin &gt; Upload.
        </p>
      )}

      {hasOwn && !leveledBase && (
        <div className="mt-4 border-t border-border-subtle pt-3">
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              armed === "remove"
                ? run({ action: "removeOwn", programId: program.id, levelKey }, `${label} uses ${parent ? `${levelKeyLabel(program, parent)}'s` : "the built-in"} workouts again.`)
                : setArmed("remove")
            }
            className="text-xs font-semibold text-muted hover:text-foreground"
          >
            {armed === "remove"
              ? `Tap again: delete ${label}'s own workouts`
              : parent
                ? `Use ${levelKeyLabel(program, parent)}'s workouts again`
                : "Go back to the built-in workouts"}
          </button>
        </div>
      )}
      {message?.error && <p className="mt-2 text-xs font-semibold text-rival-red">{message.error}</p>}
      {message?.ok && <p className="mt-2 text-xs font-semibold text-emerald-500">{message.ok}</p>}
    </section>
  );
}

// Admin > Programs > program > level: months, then weeks.
export default function AdminWeekList({ programId, levelKey: rawKey }) {
  const levelKey = decodeLevelKey(rawKey);
  const { programs } = usePrograms();
  const program = programs.find((p) => p.id === programId);
  const { status, reload } = useLevelStatus(programId);
  const [month, setMonth] = useState(initialMonth);

  if (!program || !editableLevelKeys(program).includes(levelKey)) {
    return <p className="text-sm text-muted-2">Program or level not found.</p>;
  }

  const weeks = getWeeksForLevel(program, levelKey);
  const months = [...new Set(weeks.map((w) => monthOf(w.week)))];
  const shown = months.includes(month) ? month : months[0];

  return (
    <div>
      <AdminEditorBar program={program} levelKey={levelKey} own={status?.own} />
      <p className="text-xs font-bold uppercase tracking-wide text-muted-2">Program banner · every level</p>
      <ImageSlot
        mediaKey={`program-hero:${program.id}`}
        alt={`${program.title} banner`}
        label="Add banner"
        className="mt-1.5 mb-4 h-32 w-full rounded-2xl"
      />
      <div className="flex gap-1 overflow-x-auto" role="tablist" aria-label="Month">
        {months.map((m) => (
          <button
            key={m}
            role="tab"
            aria-selected={m === shown}
            onClick={() => setMonth(m)}
            className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold ${
              m === shown ? "bg-foreground text-background" : "border border-border-subtle text-muted"
            }`}
          >
            Month {m}
          </button>
        ))}
      </div>
      <p className="mt-3 text-sm text-muted-2">Pick a week to edit.</p>
      <div className="mt-2 grid grid-cols-2 gap-2">
        {weeks
          .filter((w) => monthOf(w.week) === shown)
          .map((w) => (
            <Link
              key={w.week}
              href={levelHref(programId, levelKey, `/${w.week}`)}
              className="rounded-xl border border-border-subtle bg-surface p-3 text-sm font-bold text-foreground transition hover:border-rival-red/40"
            >
              Week {w.week}
              <span className="mt-0.5 block truncate text-[11px] font-normal text-muted-2">{w.title}</span>
            </Link>
          ))}
      </div>
      <LevelTools program={program} levelKey={levelKey} own={status?.own} onChanged={reload} />
    </div>
  );
}
