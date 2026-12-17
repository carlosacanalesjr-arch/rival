"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { usePrograms } from "@/app/lib/ProgramsContext";
import { FLAT_LEVEL_KEY, editableLevelKeys, levelKeyLabel, levelSetup, parseLevelKey } from "@/app/lib/programsData";
import { BackIcon } from "@/app/components/admin/AdminIcons";
import { levelHref, sourceText, useLevelStatus } from "@/app/components/admin/AdminEditorBar";

// Admin > Programs > a program: pick the level (and agency focus) to edit. Single-level programs
// (HYROX Beginner, …) go straight to their weeks.
export default function AdminProgramRouter({ programId }) {
  const router = useRouter();
  const { programs } = usePrograms();
  const program = programs.find((p) => p.id === programId);
  const setup = program ? levelSetup(program) : null;
  const fixed = setup?.mode === "fixed";
  const { status } = useLevelStatus(programId);

  useEffect(() => {
    if (!program || !setup) router.replace("/admin");
    else if (fixed) router.replace(levelHref(programId, FLAT_LEVEL_KEY));
  }, [program, setup, fixed, programId, router]);

  if (!program || !setup || fixed) return null; // redirecting

  const keys = editableLevelKeys(program);
  return (
    <div>
      <button onClick={() => router.push("/admin")} className="flex items-center gap-2 text-sm text-muted hover:text-foreground">
        <BackIcon /> Programs
      </button>
      <h1 className="mt-3 text-xl font-extrabold text-foreground">{program.title}</h1>
      <p className="mt-1 text-sm text-muted-2">
        Pick the level to edit. Members only see the level they&apos;re enrolled in
        {setup.focusOptions ? ", and their agency focus's workouts when that focus has its own" : ""}.
      </p>
      {setup.mode === "optional" && (
        <p className="mt-2 text-xs text-muted-2">
          Levels start out sharing one set of workouts. Editing a level gives it its own copy; the shared workouts keep
          going to the levels without one.
        </p>
      )}
      <div className="mt-4 space-y-2" data-testid="level-list">
        {keys.map((key) => {
          const { focus } = parseLevelKey(key);
          const src = status ? sourceText(program, key, status.own) : null;
          return (
            <Link
              key={key}
              href={levelHref(programId, key)}
              className={`flex items-center justify-between gap-3 rounded-xl border bg-surface p-3 transition hover:border-rival-red/40 ${
                focus ? "ml-5 border-border-subtle/60" : "border-border-subtle"
              }`}
            >
              <span className={`text-sm text-foreground ${focus ? "font-semibold" : "font-bold"}`}>
                {focus ? `${focus}` : levelKeyLabel(program, key)}
                {focus && <span className="text-[11px] font-normal text-muted-2"> · {parseLevelKey(key).level}</span>}
              </span>
              <span className={`shrink-0 text-right text-[11px] ${src?.own ? "font-bold text-emerald-500" : "text-muted-2"}`}>
                {src ? src.text : ""}
              </span>
            </Link>
          );
        })}
      </div>
      {status?.storage === "unavailable" && (
        <p className="mt-4 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-foreground-secondary">
          Saving changes needs supabase/migrations/20261226000000_program_sheet_sync.sql (the same SQL as Admin &gt;
          Upload). Until it&apos;s run you can look around, but changes can&apos;t be saved.
        </p>
      )}
    </div>
  );
}
