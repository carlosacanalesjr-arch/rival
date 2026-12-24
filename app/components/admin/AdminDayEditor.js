"use client";

import { useState } from "react";
import { usePrograms } from "@/app/lib/ProgramsContext";
import { editableLevelKeys, getWeeksForLevel, levelKeyLabel } from "@/app/lib/programsData";
import { useLegacyDayEdit } from "@/app/lib/ExerciseContentContext";
import { formatPrescription, getSectionSlug } from "@/app/components/ExerciseBreakdown";
import VideoLinkField from "@/app/components/VideoLinkField";
import ExerciseRowForm from "@/app/components/admin/ExerciseRowForm";
import AdminEditorBar, { decodeLevelKey, useLevelStatus, useProgramEdit } from "@/app/components/admin/AdminEditorBar";
import ImageSlot from "@/app/components/ImageSlot";
import { shiftExerciseImagesUp } from "@/app/lib/programImages";

export const SECTIONS = [
  { key: "warmup", title: "Warm-Up" },
  { key: "exercises", title: "Exercises" },
  { key: "cooldown", title: "Cooldown" },
];

// Explicit-save field, matching ExerciseRowForm's pattern — typing only updates local
// draft state; nothing is written to the persisted override until Save is clicked.
export function DayLabelField({ label, onSave, title = "Day label", placeholder = "Optional day label" }) {
  const [value, setValue] = useState(label || "");
  const dirty = value !== (label || "");

  return (
    <div className="mt-3">
      <label className="text-xs font-bold uppercase tracking-wide text-muted-2">{title}</label>
      <div className="mt-1 flex items-center gap-2">
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={placeholder}
          className="min-w-0 flex-1 rounded-lg border border-border-subtle bg-surface px-2 py-1.5 text-sm text-foreground outline-none focus:border-rival-red"
        />
        {dirty && (
          <button type="button" onClick={() => onSave(value)} className="shrink-0 text-xs font-bold text-rival-red">
            Save
          </button>
        )}
      </div>
    </div>
  );
}

// `mediaKeyPrefix`: the Pilates editor's video links (stored by key). Without it (program days),
// the video link is part of the exercise itself (`showVideo`).
// `imageKeyPrefix` (program days): "<program>:<level>:<week>:<day>" for each exercise's thumbnail,
// saved for exactly that level; `inheritedLabel` marks one shown from another level.
export function ExerciseSectionEditor({
  title,
  items,
  mediaKeyPrefix,
  imageKeyPrefix,
  inheritedLabel,
  showVideo = false,
  disabled = false,
  editingIndex,
  onStartEdit,
  onCancelEdit,
  onAdd,
  onEdit,
  onRemove,
}) {
  const sectionSlug = getSectionSlug(title);
  return (
    <div className="mt-4">
      <p className="text-xs font-bold uppercase tracking-wide text-muted-2">{title}</p>
      <div className="mt-2 space-y-2">
        {(items || []).map((item, i) =>
          editingIndex === i ? (
            <ExerciseRowForm key={i} item={item} onSave={(next) => onEdit(i, next)} onCancel={onCancelEdit} showVideo={showVideo} />
          ) : (
            <div
              key={i}
              className="flex items-center justify-between gap-2 rounded-xl border border-border-subtle bg-surface p-3"
            >
              {imageKeyPrefix && (
                <ImageSlot
                  mediaKey={`exercise:${imageKeyPrefix}:${sectionSlug}:${i}`}
                  uploadedImageUrl={item.imageUrl}
                  alt={item.name}
                  compact
                  showLabel={false}
                  exactLevel
                  inheritedLabel={inheritedLabel}
                  className="h-11 w-11 shrink-0 rounded-lg"
                />
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-foreground">{item.name}</p>
                <p className="text-[11px] text-muted-2">{formatPrescription(item)}</p>
                {item.notes && <p className="mt-0.5 text-[11px] text-muted-2">{item.notes}</p>}
                {mediaKeyPrefix ? (
                  <VideoLinkField mediaKey={`exercise:${mediaKeyPrefix}:${sectionSlug}:${i}`} />
                ) : item.videoUrl ? (
                  <a href={item.videoUrl} target="_blank" rel="noreferrer" className="mt-0.5 block truncate text-[11px] font-semibold text-rival-red">
                    ▶ {item.videoUrl}
                  </a>
                ) : null}
              </div>
              <div className="flex shrink-0 gap-3">
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onStartEdit(i)}
                  className="text-[11px] font-semibold text-rival-red"
                >
                  Edit
                </button>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    if (window.confirm(`Remove "${item.name}"?`)) onRemove(i);
                  }}
                  className="text-[11px] font-semibold text-muted-2 hover:text-foreground-secondary"
                >
                  Remove
                </button>
              </div>
            </div>
          )
        )}
        {editingIndex === "new" ? (
          <ExerciseRowForm item={null} onSave={(next) => onAdd(next)} onCancel={onCancelEdit} showVideo={showVideo} />
        ) : (
          <button
            type="button"
            disabled={disabled}
            onClick={() => onStartEdit("new")}
            className="w-full rounded-xl border border-dashed border-border-subtle p-3 text-xs font-semibold text-muted-2 transition hover:border-border-strong hover:text-foreground-secondary"
          >
            + Add exercise
          </button>
        )}
      </div>
    </div>
  );
}

const emptyDay = (day) => ({ day, warmup: [], exercises: [], cooldown: [] });

// The old editor saved on this device only: offer to publish or discard it.
function LegacyEdit({ edit, onPublish, onDiscard, busy }) {
  if (!edit) return null;
  return (
    <div className="mb-4 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-foreground-secondary">
      <p className="font-bold text-foreground">This device has an older edit of this day that members never saw</p>
      <p className="mt-1">
        The previous editor saved changes in this browser only. Publish it to make it this level&apos;s workout for members,
        or discard it.
      </p>
      <div className="mt-2 flex gap-3">
        <button type="button" disabled={busy} onClick={onPublish} className="font-bold text-rival-red disabled:opacity-50">
          Publish it
        </button>
        <button type="button" disabled={busy} onClick={onDiscard} className="font-semibold text-muted hover:text-foreground">
          Discard
        </button>
      </div>
    </div>
  );
}

// Admin > Programs > program > level > week > day. Every change is saved for members right away,
// for this level only.
export default function AdminDayEditor({ programId, levelKey: rawKey, week, day }) {
  const levelKey = decodeLevelKey(rawKey);
  const { programs, contentReady } = usePrograms();
  const program = programs.find((p) => p.id === programId);
  const { status, reload } = useLevelStatus(programId);
  const { send, busy } = useProgramEdit(reload);
  const legacy = useLegacyDayEdit(programId, levelKey, week, day);
  // editing: { [section]: index | "new" | undefined } — which row (if any) is open for edit
  const [editing, setEditing] = useState({});
  const [pending, setPending] = useState(null); // the day as just saved, until the reload shows it
  const [error, setError] = useState(null);

  const valid = program && editableLevelKeys(program).includes(levelKey);
  const weekData = valid ? getWeeksForLevel(program, levelKey).find((w) => w.week === week) : null;
  if (!valid || !weekData || day < 1 || day > 7) return <p className="text-sm text-muted-2">Not found.</p>;
  // Wait for the saved workouts, so an edit never starts from the built-in ones by mistake.
  if (!contentReady || !status) {
    return (
      <div>
        <AdminEditorBar program={program} levelKey={levelKey} week={week} day={day} own={status?.own} />
        <p className="text-sm text-muted-2">Loading this level&apos;s workouts…</p>
      </div>
    );
  }

  const baseDay = weekData.days?.find((d) => d.day === day) || emptyDay(day);
  const content = pending || baseDay;
  const label = levelKeyLabel(program, levelKey);
  // Images for exactly this level; one shown from a less specific level says where it's from.
  const imagePrefix = `${programId}:${levelKey}:${week}:${day}`;
  const inheritedLabel = (from) => `From ${levelKeyLabel(program, from)}`;
  const hasOwn = Boolean(status?.own?.[levelKey]);

  const save = async (nextDay, { confirmCopy = true } = {}) => {
    if (confirmCopy && status && !hasOwn && !window.confirm(
      `This is the first change to ${label}'s own workouts. All of its weeks are copied from the workouts it uses now, then your change is saved. From then on, changes elsewhere don't reach ${label}. Members on ${label} see it right away.`
    )) return false;
    setError(null);
    setPending(nextDay);
    const out = await send({ action: "saveDay", programId, levelKey, week, day, content: nextDay });
    setPending(null);
    if (out.error) {
      setError(out.error);
      return false;
    }
    return true;
  };

  const mutate = (section, updater) => save({ ...content, [section]: updater(content[section] || []) });
  const startEdit = (section, index) => setEditing((e) => ({ ...e, [section]: index }));
  const cancelEdit = (section) => setEditing((e) => ({ ...e, [section]: undefined }));

  return (
    <div>
      <AdminEditorBar program={program} levelKey={levelKey} week={week} day={day} own={status?.own} />

      <LegacyEdit
        edit={legacy.edit}
        busy={busy}
        onPublish={async () => {
          const { updatedAt, ...old } = legacy.edit;
          void updatedAt;
          if (await save({ ...old, day })) legacy.discard();
        }}
        onDiscard={() => {
          if (window.confirm("Discard the older edit saved on this device?")) legacy.discard();
        }}
      />

      <div className="flex items-center gap-3">
        <ImageSlot
          mediaKey={`day-thumb:${imagePrefix}`}
          alt={`Week ${week} Day ${day} thumbnail`}
          compact
          showLabel={false}
          exactLevel
          inheritedLabel={inheritedLabel}
          className="h-14 w-14 shrink-0 rounded-xl"
        />
        <div className="min-w-0">
          <h1 className="text-lg font-extrabold text-foreground">
            Week {week} · Day {day}
            {weekData.title ? <span className="text-sm font-semibold text-muted-2"> · {weekData.title}</span> : null}
          </h1>
          <p className="text-[11px] text-muted-2">Day thumbnail for {label}</p>
        </div>
      </div>
      <p className="mt-1 text-[11px] text-muted-2">
        Changes save for members on <b className="text-foreground-secondary">{label}</b> as soon as you tap Save.
        {busy ? " Saving…" : ""}
      </p>
      {error && <p className="mt-2 text-xs font-semibold text-rival-red">{error}</p>}

      {/* Keyed by the saved label so it resets after a save or a level switch. */}
      <DayLabelField
        key={`${levelKey}|${content.label || ""}`}
        label={content.label}
        title="Today's focus"
        placeholder="Optional, e.g. Sled & Run Technique"
        onSave={(next) => save({ ...content, label: next.trim() })}
      />
      <DayLabelField
        key={`guide|${levelKey}|${content.guideVideoUrl || ""}`}
        label={content.guideVideoUrl}
        title="Guide video (YouTube link, optional)"
        placeholder="https://www.youtube.com/watch?v=…"
        onSave={(next) => save({ ...content, guideVideoUrl: next.trim() })}
      />

      {SECTIONS.map(({ key, title }) => (
        <ExerciseSectionEditor
          key={key}
          title={title}
          items={content[key]}
          showVideo
          imageKeyPrefix={imagePrefix}
          inheritedLabel={inheritedLabel}
          disabled={busy}
          editingIndex={editing[key]}
          onStartEdit={(index) => startEdit(key, index)}
          onCancelEdit={() => cancelEdit(key)}
          onAdd={async (item) => {
            if (await mutate(key, (items) => [...items, item])) cancelEdit(key);
          }}
          onEdit={async (index, nextItem) => {
            if (await mutate(key, (items) => items.map((it, i) => (i === index ? nextItem : it)))) cancelEdit(key);
          }}
          onRemove={async (index) => {
            const count = (content[key] || []).length;
            if (await mutate(key, (items) => items.filter((_, i) => i !== index))) {
              // Thumbnails are saved by position: keep each with its exercise.
              await shiftExerciseImagesUp(`exercise:${imagePrefix}:${getSectionSlug(title)}`, index, count);
            }
          }}
        />
      ))}

      {hasOwn && (
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            if (!window.confirm(`Put this day back to what ${label} would show without your changes to it?`)) return;
            setError(null);
            const out = await send({ action: "revertDay", programId, levelKey, week, day });
            if (out.error) setError(out.error);
          }}
          className="mt-6 text-xs font-semibold text-muted-2 hover:text-foreground-secondary disabled:opacity-50"
        >
          Reset this day
        </button>
      )}
    </div>
  );
}
