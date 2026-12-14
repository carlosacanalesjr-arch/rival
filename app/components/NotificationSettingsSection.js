"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/app/lib/supabase";
import {
  NOTIFICATION_PREFS_TABLE,
  NOTIFICATION_PREF_COLUMNS,
  NOTIFICATION_PREF_BASE_COLUMNS,
  isMissingColumnError,
  NOTIFICATION_PREF_DEFAULTS,
  NOTIFICATION_PREF_OPTIONS,
  prefsFromRow,
  isMissingTableError,
} from "@/app/lib/notificationPrefs";

function Toggle({ checked, disabled, onChange, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition disabled:opacity-40 ${
        checked ? "bg-rival-red" : "bg-surface-raised"
      }`}
    >
      <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition ${checked ? "translate-x-6" : "translate-x-1"}`} />
    </button>
  );
}

// Settings: which reminders the member gets. Every change saves right away; the server checks
// these before sending any reminder (app/lib/server/notificationPrefs.js).
export default function NotificationSettingsSection({ user }) {
  const [prefs, setPrefs] = useState(NOTIFICATION_PREF_DEFAULTS);
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState(null);
  const [error, setError] = useState("");
  // The table doesn't exist until its SQL is run: hide the section until then.
  const [unavailable, setUnavailable] = useState(false);
  // Settings whose column a later migration adds, hidden until it's run.
  const [missingLater, setMissingLater] = useState(false);
  const options = NOTIFICATION_PREF_OPTIONS.filter((o) => !(missingLater && o.addedLater));

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const read = (columns) => supabase.from(NOTIFICATION_PREFS_TABLE).select(columns).eq("user_id", user.id).maybeSingle();
      let { data, error: fetchError } = await read(NOTIFICATION_PREF_COLUMNS);
      if (isMissingColumnError(fetchError)) {
        ({ data, error: fetchError } = await read(NOTIFICATION_PREF_BASE_COLUMNS));
        if (!cancelled) setMissingLater(true);
      }
      if (cancelled) return;
      if (isMissingTableError(fetchError)) {
        setUnavailable(true);
      } else if (fetchError) {
        console.error("Failed to load notification settings:", fetchError);
        setError("Couldn't load your notification settings right now.");
      } else {
        setPrefs(prefsFromRow(data));
      }
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [user.id]);

  const handleChange = async (option, value) => {
    const previous = prefs;
    const next = { ...prefs, [option.key]: value };
    setPrefs(next);
    setError("");
    setSavingKey(option.key);
    // Save every shown column, so the row always matches what's on screen.
    const row = { user_id: user.id, updated_at: new Date().toISOString() };
    for (const o of options) row[o.column] = next[o.key];
    const { error: saveError } = await supabase.from(NOTIFICATION_PREFS_TABLE).upsert(row, { onConflict: "user_id" });
    if (saveError) {
      console.error("Failed to save notification settings:", saveError);
      setPrefs(previous);
      setError("Couldn't save that change. Please try again.");
    }
    setSavingKey(null);
  };

  if (unavailable) return null;
  return (
    <section>
      <h2 className="text-lg font-extrabold text-foreground">Notifications</h2>
      <p className="mt-1 text-sm text-muted-2">Choose which reminders you get.</p>
      <ul className="mt-4 space-y-4">
        {options.map((option) => (
          <li key={option.key} className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="text-sm font-bold text-foreground">{option.label}</p>
              <p className="mt-0.5 text-sm text-muted-2">{option.description}</p>
            </div>
            <Toggle
              label={option.label}
              checked={prefs[option.key]}
              disabled={loading || savingKey !== null}
              onChange={(value) => handleChange(option, value)}
            />
          </li>
        ))}
      </ul>
      {error && <p className="mt-3 text-sm text-red-500">{error}</p>}
    </section>
  );
}
