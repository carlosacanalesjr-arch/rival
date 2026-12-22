"use client";

import { useState } from "react";
import { useAuth } from "@/app/lib/AuthContext";
import { authFetch } from "@/app/lib/authFetch";
import { useChallenges } from "@/app/lib/ChallengesContext";
import { MOVEMENT_STANDARD_MAX } from "@/app/lib/dekaTests";

const GROUP_NAMES = {
  "situp-throws": "DEKA sit-up throws",
  "dead-ball": "Dead Ball Over the Shoulder",
  "box-overs": "Box Step/Jump Overs",
  "ram-lunges": "RAM Alternating Reverse Lunges",
  "ram-burpees": "RAM Burpees",
  "wall-balls": "Wall Balls",
  "air-squats": "Max Air Squats",
  burpees: "Max Burpees",
};

// A test's movement standard (DEKA tests, app/lib/dekaTests.js; HYROX Wall Balls,
// app/lib/hyroxWallBalls.js): written by the admin right here on the challenge page (or in Admin >
// Challenges > Templates), shown to members before they record. One text per movement, shared by
// its tests (`challenge.settingsKey` / `settingsGroup` say where it's saved).
export default function MovementStandard({ challenge, compact = false }) {
  const { user } = useAuth();
  const { reloadChallengeDefinitions } = useChallenges();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const text = challenge.movementStandard || "";
  const canEdit = Boolean(user?.isTrainer) && !compact;

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await authFetch("/api/admin/challenges", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "test-settings",
          key: challenge.settingsKey,
          group: challenge.settingsGroup,
          patch: { movementStandard: draft },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Couldn't save. Try again.");
      await reloadChallengeDefinitions();
      setEditing(false);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  if (editing) {
    return (
      <div data-testid="movement-standard-editor">
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          rows={8}
          maxLength={MOVEMENT_STANDARD_MAX}
          aria-label="Movement standard"
          placeholder="What counts as a rep: start position, depth, the finish, what doesn't count…"
          className="w-full rounded-xl border border-border-subtle bg-background px-3 py-2.5 text-sm text-foreground placeholder:text-muted-3 focus:border-rival-red focus:outline-none"
        />
        <p className="mt-1 text-meta text-muted-3">
          Shown on every {GROUP_NAMES[challenge.settingsGroup] || challenge.formatGroup?.movementName || "matching"} test and in the submit form. {draft.length}/{MOVEMENT_STANDARD_MAX}
        </p>
        {error && <p className="mt-1 text-xs text-rival-red">{error}</p>}
        <div className="mt-2 flex gap-2">
          <button type="button" onClick={() => setEditing(false)} className="btn btn-secondary flex-1" disabled={saving}>
            Cancel
          </button>
          <button type="button" onClick={save} className="btn btn-primary flex-1" disabled={saving}>
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div data-testid="movement-standard">
      {text ? (
        <p className="whitespace-pre-line">{text}</p>
      ) : (
        <p className="text-muted-2">The movement standard is coming soon.</p>
      )}
      {canEdit && (
        <button
          type="button"
          onClick={() => {
            setDraft(text);
            setEditing(true);
          }}
          className="mt-2 text-meta font-semibold text-rival-red"
        >
          {text ? "Edit movement standard" : "Write the movement standard"}
        </button>
      )}
    </div>
  );
}
