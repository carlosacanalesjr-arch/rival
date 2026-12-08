"use client";

import Link from "next/link";
import { ExerciseGroup } from "@/app/components/ExerciseBreakdown";
import { useContentEntry } from "@/app/lib/ExerciseContentContext";
import { getClassType } from "@/app/lib/pilates/pilatesConfig";
import { buildBaseClass, pilatesClassKey, pilatesVideoKey } from "@/app/lib/pilates/pilatesContent";
import { usePilatesAccess } from "@/app/lib/pilates/PilatesAccessContext";
import PilatesVideoPlayer from "@/app/components/pilates/PilatesVideoPlayer";
import { PilatesHeader, NotFound } from "@/app/components/pilates/PilatesShared";

function FocusRow({ label, value }) {
  return (
    <div className="rounded-xl border border-border-subtle bg-surface-raised p-3">
      <p className="text-[10px] uppercase tracking-wide text-muted-2">{label}</p>
      <p className={`mt-1 text-sm font-bold ${value ? "text-foreground" : "text-muted-2"}`}>{value || "To be added"}</p>
    </div>
  );
}

// One class: video, Today's Focus, Recommended Equipment, and the exercise list. Content comes
// from buildBaseClass() with any trainer edits from /admin/pilates layered on top.
export default function PilatesClassPage({ slug, classNumber }) {
  const type = getClassType(slug);
  const valid = type && Number.isInteger(classNumber) && classNumber >= 1 && classNumber <= type.classCount;
  const { content } = useContentEntry(pilatesClassKey(slug, classNumber), valid ? buildBaseClass(slug, classNumber) : undefined);
  const { isTrainer } = usePilatesAccess();

  if (!valid) return <NotFound />;

  const focus = content.focus || {};
  const equipment = content.equipment || [];
  // Same media-key prefix shape ExerciseGroup uses elsewhere, so exercise images and video
  // links added here or in /admin/pilates show up in both.
  const exerciseKeyPrefix = pilatesClassKey(slug, classNumber);

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <PilatesHeader
        title={content.label}
        backHref={`/programs/pilates/${slug}`}
        right={
          isTrainer && (
            <Link href={`/admin/pilates/${slug}/${classNumber}`} className="shrink-0 text-xs font-semibold text-rival-red">
              Edit
            </Link>
          )
        }
      />

      <main className="mx-auto w-full max-w-md flex-1 pb-16">
        <PilatesVideoPlayer mediaKey={pilatesVideoKey(slug, classNumber)} title={content.label} />

        <div className="px-4 pt-4">
          <span className="inline-block rounded-full bg-rival-red/15 px-2.5 py-1 text-[11px] font-bold text-rival-red">
            {type.name}
          </span>
          <h2 className="mt-2 text-xl font-extrabold text-foreground">{content.label}</h2>
        </div>

        <section className="mx-4 mt-5 rounded-2xl border border-border-subtle bg-surface p-4">
          <h3 className="text-sm font-extrabold text-foreground">Today&apos;s Focus</h3>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <div className="col-span-2">
              <FocusRow label="Target areas" value={focus.targetAreas} />
            </div>
            <FocusRow label="Class length" value={focus.length} />
            <FocusRow label="Intensity" value={focus.intensity} />
          </div>
          <p className={`mt-3 text-sm leading-relaxed ${focus.description ? "text-muted" : "text-muted-2"}`}>
            {focus.description || "Class description coming soon."}
          </p>
        </section>

        <section className="mx-4 mt-4 rounded-2xl border border-border-subtle bg-surface p-4">
          <h3 className="text-sm font-extrabold text-foreground">Recommended Equipment</h3>
          {equipment.length > 0 ? (
            <ul className="mt-3 flex flex-wrap gap-2">
              {equipment.map((item) => (
                <li
                  key={item}
                  className="rounded-full border border-border-subtle bg-surface-raised px-3 py-1 text-xs font-semibold text-foreground-secondary"
                >
                  {item}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-muted-2">No equipment needed.</p>
          )}
        </section>

        <section className="mx-4 mt-4 rounded-2xl border border-border-subtle bg-surface p-4">
          <h3 className="text-sm font-extrabold text-foreground">Exercises</h3>
          <div className="mt-3">
            <ExerciseGroup title="Warm-Up" items={content.warmup} keyPrefix={exerciseKeyPrefix} />
            <ExerciseGroup title="Exercises" items={content.exercises} keyPrefix={exerciseKeyPrefix} />
            <ExerciseGroup title="Cooldown" items={content.cooldown} keyPrefix={exerciseKeyPrefix} />
          </div>
        </section>
      </main>
    </div>
  );
}
