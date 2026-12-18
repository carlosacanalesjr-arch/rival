"use client";

import ImageSlot from "@/app/components/ImageSlot";
import VideoLinkField from "@/app/components/VideoLinkField";
import { matchCardioExerciseName, parseCardioAmount } from "@/app/lib/cardioConversions";

function SwapIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
      <path d="M7 3 3 7l4 4M3 7h13a4 4 0 0 1 4 4v1M17 21l4-4-4-4M21 17H8a4 4 0 0 1-4-4v-1" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// Turns { sets, reps, duration, rest } into a single compact line, e.g. "3 × 12 · Rest 60 sec"
// or "25 min · Zone 2". Any subset of fields can be present depending on the exercise.
export function formatPrescription(item) {
  const parts = [];
  if (item.sets && item.reps) parts.push(`${item.sets} × ${item.reps}`);
  else if (item.reps) parts.push(item.reps);
  else if (item.sets) parts.push(`${item.sets} sets`);
  if (item.duration) parts.push(item.duration);
  if (item.intensity) parts.push(item.intensity);
  if (item.rest) parts.push(`Rest ${item.rest}`);
  return parts.join(" · ");
}

// A day's equipment list (from a CSV upload), e.g. "Equipment: Sled, Rower".
export function DayEquipment({ equipment }) {
  if (!Array.isArray(equipment) || equipment.length === 0) return null;
  return <p className="mt-1 text-[11px] text-muted-2">Equipment: {equipment.join(", ")}</p>;
}

// Exported so any other UI that needs to build/match an exercise's MediaContext key (e.g.
// the admin editor) derives the exact same slug instead of duplicating this regex and
// risking drift.
export function getSectionSlug(title) {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, "-");
}

// Shared between the phase-accordion breakdown (ProgramDetail) and the day-thumbnail
// breakdown (TrainingFlow) so both views render exercise media identically and — critically
// — derive the exact same MediaContext key for a given exercise, so an image/video added in
// one view shows up in the other. Exercise items don't carry a stable id, so the key is
// built from position within program/week/day/section (`keyPrefix` is
// `${programId}:${week}:${day}`) — stable as long as the seed data for that slot isn't
// reordered.
//
// With `onToggle`, each exercise gets a check box (the training screen): `completed` lists the
// checked ones as "<section slug>:<index>", e.g. "exercises:0" or "warm-up:1", and
// onToggle(thatKey) flips one.
//
// `imageKeyPrefix` (optional) is the same with the member's own level key: images look up the
// level chain from there (app/lib/programImages.js), while video links keep `keyPrefix`.
//
// `onSwap` is optional too — only TrainingFlow passes it (the "Swap" button on cardio exercises,
// which opens the Cardio Converter), so ProgramDetail's read-only breakdown never shows it. Shown
// only on rows that both (a) match a cardio_conversions exercise by name and (b) have a `reps`
// prescription the converter can read an amount/unit from (app/lib/cardioConversions.js).
export function ExerciseGroup({ title, items, keyPrefix, imageKeyPrefix, completed, onToggle, onSwap }) {
  if (!items || items.length === 0) return null;
  const sectionSlug = getSectionSlug(title);
  const done = new Set(completed || []);
  return (
    <div className="mt-2 first:mt-0">
      <p className="text-[10px] font-bold uppercase tracking-wide text-muted-2">{title}</p>
      <ul className="mt-1.5 space-y-2.5">
        {items.map((item, i) => {
          const cardioName = onSwap ? matchCardioExerciseName(item.name) : null;
          const parsedAmount = cardioName ? parseCardioAmount(item.reps) : null;
          const canSwap = Boolean(cardioName && parsedAmount);
          return (
            <li key={i} className="flex gap-2.5">
              {onToggle && (
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={done.has(`${sectionSlug}:${i}`)}
                  aria-label={`${item.name} done`}
                  onClick={() => onToggle(`${sectionSlug}:${i}`)}
                  className={`mt-2.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border transition ${
                    done.has(`${sectionSlug}:${i}`)
                      ? "border-emerald-500 bg-emerald-500 text-black"
                      : "border-border-subtle text-transparent hover:border-border-strong"
                  }`}
                >
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden>
                    <path d="m5 12 5 5L20 7" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </button>
              )}
              <ImageSlot
                mediaKey={`exercise:${imageKeyPrefix || keyPrefix}:${sectionSlug}:${i}`}
                uploadedImageUrl={item.imageUrl}
                alt={item.name}
                compact
                showLabel={false}
                className="h-11 w-11 shrink-0 rounded-lg"
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs font-semibold text-foreground-secondary">{item.name}</span>
                  <span className="shrink-0 text-[11px] text-muted-2">{formatPrescription(item)}</span>
                </div>
                {item.adjustedFrom && (
                  <p className="mt-0.5 text-[10px] font-semibold text-amber-400">Tapered · was {formatPrescription(item.adjustedFrom)}</p>
                )}
                {item.notes && <p className="mt-0.5 text-[11px] text-muted-2">{item.notes}</p>}
                <VideoLinkField mediaKey={`exercise:${keyPrefix}:${sectionSlug}:${i}`} uploadedVideoUrl={item.videoUrl} />
                {canSwap && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSwap({ item, index: i, cardioName, parsedAmount });
                    }}
                    className="mt-1.5 flex items-center gap-1 text-[11px] font-bold text-rival-red"
                  >
                    <SwapIcon /> Swap
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
