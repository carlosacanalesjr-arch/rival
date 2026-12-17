"use client";

import Link from "next/link";
import { usePrograms } from "@/app/lib/ProgramsContext";
import { editableLevelKeys, getDaysForWeek, getWeeksForLevel, levelKeyLabel } from "@/app/lib/programsData";
import ImageSlot from "@/app/components/ImageSlot";
import AdminEditorBar, { decodeLevelKey, levelHref, useLevelStatus } from "@/app/components/admin/AdminEditorBar";

// Admin > Programs > program > level > week: the week's days.
export default function AdminDayList({ programId, levelKey: rawKey, week }) {
  const levelKey = decodeLevelKey(rawKey);
  const { programs } = usePrograms();
  const program = programs.find((p) => p.id === programId);
  const { status } = useLevelStatus(programId);

  if (!program || !editableLevelKeys(program).includes(levelKey)) {
    return <p className="text-sm text-muted-2">Program or level not found.</p>;
  }
  const weekData = getWeeksForLevel(program, levelKey).find((w) => w.week === week);
  if (!weekData) return <p className="text-sm text-muted-2">Week not found.</p>;
  const days = getDaysForWeek(program, weekData);

  return (
    <div>
      <AdminEditorBar program={program} levelKey={levelKey} week={week} own={status?.own} />
      <h1 className="text-lg font-extrabold text-foreground">
        Week {week}
        {weekData.title ? ` · ${weekData.title}` : ""}
      </h1>
      <p className="mt-3 text-xs font-bold uppercase tracking-wide text-muted-2">
        Week card image · {levelKeyLabel(program, levelKey)}
      </p>
      <ImageSlot
        mediaKey={`week-bg:${programId}:${levelKey}:${week}`}
        alt={`Week ${week} background`}
        exactLevel
        inheritedLabel={(from) => `From ${levelKeyLabel(program, from)}`}
        className="mt-1.5 h-32 w-full rounded-2xl"
      />
      <p className="mt-4 text-sm text-muted-2">Pick a day to edit.</p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        {days.map((d) => (
          <Link
            key={d.day}
            href={levelHref(programId, levelKey, `/${week}/${d.day}`)}
            className="rounded-xl border border-border-subtle bg-surface p-3 text-center text-sm font-bold text-foreground transition hover:border-rival-red/40"
          >
            Day {d.day}
            {d.source?.label && <span className="mt-0.5 block truncate text-[11px] font-normal text-muted-2">{d.source.label}</span>}
          </Link>
        ))}
      </div>
    </div>
  );
}
