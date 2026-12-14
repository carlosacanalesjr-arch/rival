"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/app/lib/supabase";

const UNITS = ["meters", "calories", "reps"];

function emptyDraft() {
  return { name: "", unit: "meters", amount: "", male_amount: "", female_amount: "" };
}

// Turns a draft's string inputs into the row the DB expects — male/female amounts are
// optional overrides, so a blank field becomes null (falls back to the unisex `amount`,
// see ratioForSex in cardioConversions.js) rather than 0.
function toRow(draft) {
  return {
    name: draft.name.trim(),
    unit: draft.unit,
    amount: Number(draft.amount),
    male_amount: draft.male_amount.trim() === "" ? null : Number(draft.male_amount),
    female_amount: draft.female_amount.trim() === "" ? null : Number(draft.female_amount),
  };
}

function RowFields({ draft, onChange }) {
  const update = (key) => (e) => onChange({ ...draft, [key]: e.target.value });
  return (
    <div className="grid grid-cols-2 gap-2">
      <input
        value={draft.name}
        onChange={update("name")}
        placeholder="Exercise name"
        className="col-span-2 rounded-lg border border-border-subtle bg-surface px-2 py-1.5 text-xs text-foreground outline-none focus:border-rival-red"
      />
      <select
        value={draft.unit}
        onChange={update("unit")}
        className="rounded-lg border border-border-subtle bg-surface px-2 py-1.5 text-xs text-foreground outline-none focus:border-rival-red"
      >
        {UNITS.map((u) => (
          <option key={u} value={u}>
            {u}
          </option>
        ))}
      </select>
      <input
        value={draft.amount}
        onChange={update("amount")}
        placeholder="Amount = 400m run"
        inputMode="decimal"
        className="rounded-lg border border-border-subtle bg-surface px-2 py-1.5 text-xs text-foreground outline-none focus:border-rival-red"
      />
      <input
        value={draft.male_amount}
        onChange={update("male_amount")}
        placeholder="Male (optional)"
        inputMode="decimal"
        className="rounded-lg border border-border-subtle bg-surface px-2 py-1.5 text-xs text-foreground outline-none focus:border-rival-red"
      />
      <input
        value={draft.female_amount}
        onChange={update("female_amount")}
        placeholder="Female (optional)"
        inputMode="decimal"
        className="rounded-lg border border-border-subtle bg-surface px-2 py-1.5 text-xs text-foreground outline-none focus:border-rival-red"
      />
    </div>
  );
}

function toDraft(row) {
  return {
    name: row.name,
    unit: row.unit,
    amount: String(row.amount),
    male_amount: row.male_amount != null ? String(row.male_amount) : "",
    female_amount: row.female_amount != null ? String(row.female_amount) : "",
  };
}

function ExerciseRow({ row, onSave, onToggleActive }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(() => toDraft(row));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    if (!draft.name.trim() || draft.amount.trim() === "") {
      setError("Name and amount are required.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await onSave(row.id, toRow(draft));
      setEditing(false);
    } catch (err) {
      setError(err.message || "Couldn't save.");
    } finally {
      setSaving(false);
    }
  };

  if (editing) {
    return (
      <div className="rounded-xl border border-rival-red/40 bg-background p-3">
        <RowFields draft={draft} onChange={setDraft} />
        {error && <p className="mt-2 text-xs text-red-500">{error}</p>}
        <div className="mt-2 flex justify-end gap-3">
          <button
            type="button"
            onClick={() => {
              setDraft(toDraft(row));
              setEditing(false);
              setError("");
            }}
            className="text-xs font-semibold text-muted-2 hover:text-foreground-secondary"
          >
            Cancel
          </button>
          <button type="button" onClick={handleSave} disabled={saving} className="text-xs font-bold text-rival-red disabled:opacity-40">
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={`flex items-center justify-between rounded-xl border border-border-subtle bg-surface p-3 ${!row.active ? "opacity-50" : ""}`}>
      <div className="min-w-0">
        <p className="text-sm font-bold text-foreground">
          {row.name} <span className="text-xs font-normal text-muted-2">— {row.unit}</span>
        </p>
        <p className="mt-0.5 text-xs text-muted-2">
          400m run = {row.amount} {row.unit}
          {row.male_amount != null && ` · M ${row.male_amount}`}
          {row.female_amount != null && ` · F ${row.female_amount}`}
          {!row.active && " · inactive"}
        </p>
      </div>
      <div className="flex shrink-0 gap-3">
        <button type="button" onClick={() => setEditing(true)} className="text-xs font-semibold text-rival-red">
          Edit
        </button>
        <button type="button" onClick={() => onToggleActive(row)} className="text-xs font-semibold text-muted hover:text-foreground-secondary">
          {row.active ? "Deactivate" : "Activate"}
        </button>
      </div>
    </div>
  );
}

// Trainer-only editor for the cardio_conversions ratio table (see
// supabase/migrations/20261222000000_cardio_converter.sql). Real enforcement is server-side RLS
// (is_trainer()) — this page is reachable only because AdminLayout already redirects
// non-trainers away from everything under /admin, same as every other admin screen.
export default function AdminCardioConverter() {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [draft, setDraft] = useState(emptyDraft());
  const [addError, setAddError] = useState("");
  const [adding, setAdding] = useState(false);

  // No synchronous setLoading(true) as the first statement here — see the matching comment
  // in CardioConversionsContext.js for why (it's what the mount effect below calling this
  // would otherwise trip eslint-plugin-react-hooks' set-state-in-effect rule on).
  const load = async () => {
    const { data, error } = await supabase
      .from("cardio_conversions")
      .select("*")
      .order("name", { ascending: true })
      .order("unit", { ascending: true });
    if (error) {
      setLoadError(
        ["PGRST205", "42P01"].includes(error.code)
          ? "Run supabase/migrations/20261222000000_cardio_converter.sql in the Supabase SQL Editor first."
          : error.message
      );
    }
    else {
      setRows(data || []);
      setLoadError(null);
    }
    setLoading(false);
  };

  useEffect(() => {
    (async () => {
      await load();
    })();
  }, []);

  const handleSaveRow = async (id, patch) => {
    const { error } = await supabase.from("cardio_conversions").update(patch).eq("id", id);
    if (error) throw error;
    await load();
  };

  const handleToggleActive = async (row) => {
    await supabase.from("cardio_conversions").update({ active: !row.active }).eq("id", row.id);
    await load();
  };

  const handleAdd = async () => {
    if (!draft.name.trim() || draft.amount.trim() === "") {
      setAddError("Name and amount are required.");
      return;
    }
    setAdding(true);
    setAddError("");
    const { error } = await supabase.from("cardio_conversions").insert(toRow(draft));
    if (error) {
      setAddError(error.message);
    } else {
      setDraft(emptyDraft());
      await load();
    }
    setAdding(false);
  };

  return (
    <div>
      <h1 className="text-xl font-extrabold text-foreground">Cardio Converter</h1>
      <p className="mt-1 text-sm text-muted-2">
        Ratios are each exercise&apos;s amount equal to 400m of running. Everyone reads this table; only trainers can
        edit it.
      </p>

      {loading ? (
        <p className="mt-6 text-sm text-muted-2">Loading…</p>
      ) : loadError ? (
        <p className="mt-6 text-sm text-red-500">Couldn&apos;t load: {loadError}</p>
      ) : (
        <div className="mt-4 space-y-2">
          {rows.map((row) => (
            <ExerciseRow key={row.id} row={row} onSave={handleSaveRow} onToggleActive={handleToggleActive} />
          ))}
        </div>
      )}

      <h2 className="mt-8 text-lg font-extrabold text-foreground">Add exercise</h2>
      <div className="mt-3 rounded-xl border border-border-subtle bg-surface p-3">
        <RowFields draft={draft} onChange={setDraft} />
        {addError && <p className="mt-2 text-xs text-red-500">{addError}</p>}
        <div className="mt-2 flex justify-end">
          <button
            type="button"
            onClick={handleAdd}
            disabled={adding}
            className="rounded-full bg-rival-red px-3.5 py-1.5 text-xs font-bold text-white disabled:opacity-40"
          >
            {adding ? "Adding…" : "Add"}
          </button>
        </div>
      </div>
    </div>
  );
}
