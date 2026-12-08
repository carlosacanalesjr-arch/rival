"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useContentEntry } from "@/app/lib/ExerciseContentContext";
import {
  getClassType,
  PILATES_EQUIPMENT_OPTIONS,
  PILATES_INTENSITY_OPTIONS,
} from "@/app/lib/pilates/pilatesConfig";
import { buildBaseClass, pilatesClassKey, pilatesVideoKey } from "@/app/lib/pilates/pilatesContent";
import PilatesVideoPlayer from "@/app/components/pilates/PilatesVideoPlayer";
import { DayLabelField, ExerciseSectionEditor, SECTIONS } from "@/app/components/admin/AdminDayEditor";
import { BackIcon } from "@/app/components/admin/AdminIcons";

const inputClass =
  "w-full rounded-lg border border-border-subtle bg-surface px-2 py-1.5 text-sm text-foreground outline-none focus:border-rival-red";

function SectionTitle({ children }) {
  return <p className="text-xs font-bold uppercase tracking-wide text-muted-2">{children}</p>;
}

// Explicit save, like the rest of the admin editor: typing only changes the draft.
function FocusForm({ focus, onSave }) {
  const initial = {
    targetAreas: focus?.targetAreas || "",
    length: focus?.length || "",
    intensity: focus?.intensity || "",
    description: focus?.description || "",
  };
  const [draft, setDraft] = useState(initial);
  const dirty = Object.keys(initial).some((k) => draft[k] !== initial[k]);
  const update = (key) => (e) => setDraft((d) => ({ ...d, [key]: e.target.value }));
  // Keep a custom intensity typed before (or by an import) selectable instead of silently dropping it.
  const intensityOptions =
    draft.intensity && !PILATES_INTENSITY_OPTIONS.includes(draft.intensity)
      ? [draft.intensity, ...PILATES_INTENSITY_OPTIONS]
      : PILATES_INTENSITY_OPTIONS;

  return (
    <div className="mt-6">
      <SectionTitle>Today&apos;s Focus</SectionTitle>
      <div className="mt-2 space-y-2">
        <label className="block">
          <span className="text-[11px] text-muted-2">Target areas</span>
          <input value={draft.targetAreas} onChange={update("targetAreas")} placeholder="e.g. Core, glutes, posture" className={inputClass} />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className="text-[11px] text-muted-2">Class length</span>
            <input value={draft.length} onChange={update("length")} placeholder="e.g. 30 min" className={inputClass} />
          </label>
          <label className="block">
            <span className="text-[11px] text-muted-2">Intensity</span>
            <select value={draft.intensity} onChange={update("intensity")} className={inputClass}>
              <option value="">Not set</option>
              {intensityOptions.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="block">
          <span className="text-[11px] text-muted-2">Short description</span>
          <textarea
            value={draft.description}
            onChange={update("description")}
            rows={3}
            placeholder="What this class works on and how it should feel"
            className={inputClass}
          />
        </label>
      </div>
      {dirty && (
        <div className="mt-2 flex justify-end gap-3">
          <button type="button" onClick={() => setDraft(initial)} className="text-xs font-semibold text-muted-2 hover:text-foreground-secondary">
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onSave(Object.fromEntries(Object.entries(draft).map(([k, v]) => [k, v.trim()])))}
            className="text-xs font-bold text-rival-red"
          >
            Save focus
          </button>
        </div>
      )}
    </div>
  );
}

// Tap a chip to add/remove it; anything not in the quick-pick list can be typed in.
function EquipmentEditor({ equipment, onChange }) {
  const [custom, setCustom] = useState("");
  const selected = new Set(equipment);
  const extras = equipment.filter((e) => !PILATES_EQUIPMENT_OPTIONS.includes(e));

  const toggle = (item) => onChange(selected.has(item) ? equipment.filter((e) => e !== item) : [...equipment, item]);
  const addCustom = () => {
    const item = custom.trim();
    if (!item) return;
    if (!selected.has(item)) onChange([...equipment, item]);
    setCustom("");
  };

  const chip = (item) => (
    <button
      key={item}
      type="button"
      onClick={() => toggle(item)}
      aria-pressed={selected.has(item)}
      className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
        selected.has(item)
          ? "bg-rival-red text-white"
          : "border border-border-subtle text-muted-2 hover:text-foreground-secondary"
      }`}
    >
      {item}
    </button>
  );

  return (
    <div className="mt-6">
      <SectionTitle>Recommended Equipment</SectionTitle>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {PILATES_EQUIPMENT_OPTIONS.map(chip)}
        {extras.map(chip)}
      </div>
      <div className="mt-2 flex items-center gap-2">
        <input
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") addCustom();
          }}
          placeholder="Add other equipment"
          className={`${inputClass} min-w-0 flex-1`}
        />
        <button type="button" onClick={addCustom} className="shrink-0 text-xs font-bold text-rival-red">
          Add
        </button>
      </div>
      <p className="mt-1 text-[11px] text-muted-2">Changes save as you tap. Selected items show on the class page.</p>
    </div>
  );
}

// /admin/pilates/[classType]/[classNumber]: every field of one class.
export default function AdminPilatesClassEditor({ slug, classNumber }) {
  const router = useRouter();
  const type = getClassType(slug);
  const valid = type && Number.isInteger(classNumber) && classNumber >= 1 && classNumber <= type.classCount;
  const [editing, setEditing] = useState({});
  const { content, isOverridden, setDay, resetDay, addExercise, updateExercise, removeExercise } = useContentEntry(
    pilatesClassKey(slug, classNumber),
    valid ? buildBaseClass(slug, classNumber) : undefined
  );

  if (!valid) return <p className="text-sm text-muted-2">Class not found.</p>;

  const startEdit = (section, index) => setEditing((e) => ({ ...e, [section]: index }));
  const cancelEdit = (section) => setEditing((e) => ({ ...e, [section]: undefined }));

  return (
    <div>
      <button
        onClick={() => router.push(`/admin/pilates/${slug}`)}
        className="flex items-center gap-2 text-sm text-muted hover:text-foreground"
      >
        <BackIcon /> {type.name}
      </button>
      <div className="mt-3 flex items-start justify-between gap-3">
        <h1 className="text-xl font-extrabold text-foreground">
          {type.name} · Class {classNumber}
        </h1>
        <button
          type="button"
          onClick={() => router.push(`/programs/pilates/${slug}/${classNumber}`)}
          className="shrink-0 text-xs font-semibold text-rival-red"
        >
          View in app
        </button>
      </div>

      {/* Keyed by isOverridden so a reset remounts the draft-holding forms with the
          placeholder values instead of stale drafts. */}
      <DayLabelField
        key={`label:${isOverridden}`}
        title="Class title"
        placeholder="e.g. Core Burn"
        label={content.label}
        onSave={(label) => setDay({ ...content, label })}
      />

      <div className="mt-6">
        <SectionTitle>Class video</SectionTitle>
        <div className="-mx-4 mt-2">
          <PilatesVideoPlayer mediaKey={pilatesVideoKey(slug, classNumber)} title={content.label} />
        </div>
      </div>

      <FocusForm key={`focus:${isOverridden}`} focus={content.focus} onSave={(focus) => setDay({ ...content, focus })} />

      <EquipmentEditor equipment={content.equipment || []} onChange={(equipment) => setDay({ ...content, equipment })} />

      <div className="mt-6">
        <SectionTitle>Exercise list</SectionTitle>
        {SECTIONS.map(({ key, title }) => (
          <ExerciseSectionEditor
            key={key}
            title={title}
            items={content[key]}
            mediaKeyPrefix={pilatesClassKey(slug, classNumber)}
            editingIndex={editing[key]}
            onStartEdit={(index) => startEdit(key, index)}
            onCancelEdit={() => cancelEdit(key)}
            onAdd={(item) => {
              addExercise(key, item);
              cancelEdit(key);
            }}
            onEdit={(index, nextItem) => {
              updateExercise(key, index, nextItem);
              cancelEdit(key);
            }}
            onRemove={(index) => removeExercise(key, index)}
          />
        ))}
      </div>

      {isOverridden && (
        <button
          type="button"
          onClick={() => {
            if (window.confirm("Reset this class back to the placeholder content?")) resetDay();
          }}
          className="mt-6 text-xs font-semibold text-muted-2 hover:text-foreground-secondary"
        >
          Reset class to placeholder
        </button>
      )}
    </div>
  );
}
