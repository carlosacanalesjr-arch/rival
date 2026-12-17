"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { authFetch } from "@/app/lib/authFetch";
import { usePrograms } from "@/app/lib/ProgramsContext";
import {
  FLAT_LEVEL_KEY,
  editableLevelKeys,
  levelKeyFor,
  levelKeyLabel,
  levelSetup,
  parentLevelKey,
  parseLevelKey,
} from "@/app/lib/programsData";

// Shared pieces of the program editor (Admin > Programs): Program → Level (→ agency focus) →
// Month → Week → Day. The bar at the top always shows which level is being edited.

export const WEEKS_PER_MONTH = 4;
export const monthOf = (week) => Math.ceil(week / WEEKS_PER_MONTH);

// Level keys come from the URL ("Beginner~DPS%20Trooper").
export function decodeLevelKey(raw) {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export const levelHref = (programId, key, rest = "") => `/admin/${programId}/${encodeURIComponent(key)}${rest}`;

// Which levels of a program have workouts of their own: { own: { key: updatedAt }, storage }.
export function useLevelStatus(programId) {
  const [status, setStatus] = useState(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let live = true;
    authFetch(`/api/admin/program-content?programId=${encodeURIComponent(programId)}`)
      .then((r) => (r.ok ? r.json() : { storage: "error", own: {} }))
      .catch(() => ({ storage: "error", own: {} }))
      .then((s) => live && setStatus(s));
    return () => {
      live = false;
    };
  }, [programId, version]);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { status, reload };
}

// Sends one editor change; on success the app's workouts reload. Returns { ok } or { error }.
export function useProgramEdit(onDone) {
  const { reloadUploadedContent } = usePrograms();
  const [busy, setBusy] = useState(false);
  const send = useCallback(
    async (body) => {
      setBusy(true);
      try {
        const res = await authFetch("/api/admin/program-content", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        const out = await res.json().catch(() => ({}));
        if (!res.ok) return { error: out.error || "Couldn't save. Try again." };
        await reloadUploadedContent();
        onDone?.();
        return { ok: true };
      } catch {
        return { error: "Couldn't reach the server. Check your connection and try again." };
      } finally {
        setBusy(false);
      }
    },
    [reloadUploadedContent, onDone]
  );
  return { send, busy };
}

// Where a key's workouts come from right now, in words.
export function sourceText(program, key, own) {
  if (own?.[key]) return { own: true, text: "Has its own workouts" };
  const setup = levelSetup(program);
  if (key === FLAT_LEVEL_KEY) {
    return { own: false, text: setup?.mode === "optional" ? "Built-in workouts, used by every level without its own" : "Built-in workouts" };
  }
  if (setup?.mode === "leveled" && !parseLevelKey(key).focus) return { own: false, text: "Built-in workouts for this level" };
  let k = parentLevelKey(key);
  while (k && k !== FLAT_LEVEL_KEY && !own?.[k] && !(setup?.mode === "leveled" && !parseLevelKey(k).focus)) k = parentLevelKey(k);
  return { own: false, text: `Uses ${levelKeyLabel(program, k || FLAT_LEVEL_KEY)}${k === FLAT_LEVEL_KEY ? "" : "'s workouts"}` };
}

function Select({ label, value, onChange, options, testId }) {
  return (
    <label className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span className="text-[10px] font-bold uppercase tracking-wide text-white/70">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        data-testid={testId}
        className="min-w-0 rounded-lg border border-white/25 bg-black/30 px-2 py-1.5 text-sm font-bold text-white outline-none focus:border-white"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value} className="text-black">
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

// The sticky "Editing" bar. `week`/`day` are set on the week and day pages (kept when switching
// level, so the same day of another level opens).
export default function AdminEditorBar({ program, levelKey, week = null, day = null, own }) {
  const router = useRouter();
  const setup = levelSetup(program);
  const keys = editableLevelKeys(program);
  const { level, focus } = parseLevelKey(levelKey);
  const fixed = setup?.mode === "fixed";
  const rest = week ? `/${week}${day ? `/${day}` : ""}` : "";
  const go = (key) => router.push(levelHref(program.id, key, rest));

  const levelOptions = [
    ...(keys.includes(FLAT_LEVEL_KEY) && !fixed ? [{ value: FLAT_LEVEL_KEY, label: "All levels (shared)" }] : []),
    ...(setup?.levels || []).map((l) => ({ value: l, label: l })),
  ];
  const source = sourceText(program, levelKey, own);

  return (
    <div className="sticky top-12 z-20 -mx-4 mb-4 border-b border-rival-red/50 bg-rival-red px-4 py-3 text-white shadow-lg" data-testid="editor-bar">
      <div className="flex items-center justify-between gap-2">
        <p className="min-w-0 truncate text-[11px] font-bold uppercase tracking-wide text-white/80">
          Editing · {program.title}
        </p>
        <Link href="/admin" className="shrink-0 text-[11px] font-semibold text-white/80 hover:text-white">
          All programs
        </Link>
      </div>
      <p className="mt-0.5 text-xl font-extrabold leading-tight" data-testid="editing-level">
        {fixed ? `${program.title}` : levelKeyLabel(program, levelKey)}
        {fixed && <span className="text-sm font-bold text-white/80"> · {levelKeyLabel(program, FLAT_LEVEL_KEY)} only</span>}
      </p>
      {!fixed && (
        <div className="mt-2 flex gap-2">
          <Select
            label="Level"
            value={level || FLAT_LEVEL_KEY}
            testId="level-select"
            onChange={(v) => go(v === FLAT_LEVEL_KEY ? v : levelKeyFor(v, focus))}
            options={levelOptions}
          />
          {setup?.focusOptions && level && (
            <Select
              label="Agency focus"
              value={focus || ""}
              testId="focus-select"
              onChange={(v) => go(levelKeyFor(level, v || null))}
              options={[{ value: "", label: "All agencies" }, ...setup.focusOptions.map((f) => ({ value: f, label: f }))]}
            />
          )}
        </div>
      )}
      <p className="mt-2 text-[11px] text-white/85">
        {own ? (source.own ? "● " : "○ ") + source.text : "…"}
      </p>
      <nav className="mt-1.5 flex flex-wrap items-center gap-1 text-[11px] font-semibold text-white/85" aria-label="Where you are">
        <Link href={levelHref(program.id, levelKey)} className="hover:text-white">
          {fixed ? program.title : levelKeyLabel(program, levelKey)}
        </Link>
        {week && (
          <>
            <span aria-hidden>›</span>
            <Link href={`${levelHref(program.id, levelKey)}?month=${monthOf(week)}`} className="hover:text-white">
              Month {monthOf(week)}
            </Link>
            <span aria-hidden>›</span>
            <Link href={levelHref(program.id, levelKey, `/${week}`)} className="hover:text-white">
              Week {week}
            </Link>
          </>
        )}
        {day && (
          <>
            <span aria-hidden>›</span>
            <span className="text-white">Day {day}</span>
          </>
        )}
      </nav>
    </div>
  );
}
