"use client";

import { useEffect, useState } from "react";
import { socialGet, socialPost } from "@/app/lib/socialClient";
import { ACTIVITY_KINDS, ACTIVITY_LABELS, PRIVACY_LABELS, PRIVACY_LEVELS } from "@/app/lib/social";
import { Avatar } from "@/app/components/social/SocialBits";

// Settings > Friends & privacy: who can follow you and see your activity, which kinds of
// activity you share (turning one off hides what's already posted too), and who you've blocked.
// Each change saves straight away (app/api/social).
export default function FriendsPrivacySection() {
  const [state, setState] = useState({ status: "loading" });
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);

  useEffect(() => {
    let live = true;
    socialGet({ view: "settings" }).then((data) => {
      if (!live) return;
      if (!data.ok) return setState({ status: "error", error: data.error || "Couldn't load these settings." });
      if (data.available === false) return setState({ status: "unavailable", setup: data.setup });
      setState({ status: "ready", settings: data.settings, blocked: data.blocked || [] });
    });
    return () => {
      live = false;
    };
  }, []);

  const save = async (next) => {
    const previous = state.settings;
    setState((s) => ({ ...s, settings: next }));
    setSaving(true);
    setMessage(null);
    const result = await socialPost("settings", { settings: next });
    setSaving(false);
    if (!result.ok) {
      setState((s) => ({ ...s, settings: previous }));
      return setMessage({ error: true, text: result.error || "Couldn't save. Try again." });
    }
    setState((s) => ({ ...s, settings: result.settings }));
    setMessage({ text: "Saved." });
  };

  const unblock = async (person) => {
    const result = await socialPost("unblock", { userId: person.id });
    if (!result.ok) return setMessage({ error: true, text: result.error || "Couldn't unblock. Try again." });
    setState((s) => ({ ...s, blocked: s.blocked.filter((p) => p.id !== person.id) }));
    setMessage({ text: `${person.name} is unblocked.` });
  };

  return (
    <section aria-labelledby="friends-privacy-title" data-testid="friends-privacy">
      <h2 id="friends-privacy-title" className="text-lg font-extrabold text-foreground">
        Friends &amp; privacy
      </h2>
      <p className="mt-1 text-sm text-muted-2">Who can follow you, and what your friends see on their Home feed.</p>

      {state.status === "loading" && <p className="mt-4 text-sm text-muted-2">Loading…</p>}
      {state.status === "error" && <p className="mt-4 text-sm text-amber-400">{state.error}</p>}
      {state.status === "unavailable" && (
        <div className="mt-4 rounded-xl border border-dashed border-border-subtle p-4 text-sm text-muted-2">
          Friends are on the way. These settings will show up here.
          {state.setup && <p className="mt-2 text-[11px] text-muted">Admin: {state.setup}</p>}
        </div>
      )}

      {state.status === "ready" && (
        <>
          <fieldset className="mt-4 space-y-2">
            <legend className="text-xs font-semibold uppercase tracking-wide text-muted-2">Account</legend>
            {PRIVACY_LEVELS.map((level) => {
              const checked = state.settings.privacy === level;
              return (
                <label
                  key={level}
                  className={`flex cursor-pointer items-start gap-3 rounded-xl border px-4 py-3 ${
                    checked ? "border-rival-red bg-rival-red/10" : "border-border-subtle bg-surface"
                  }`}
                >
                  <input
                    type="radio"
                    name="privacy"
                    value={level}
                    checked={checked}
                    disabled={saving}
                    onChange={() => save({ ...state.settings, privacy: level })}
                    className="mt-1 accent-rival-red"
                  />
                  <span>
                    <span className="block text-sm font-semibold text-foreground">{PRIVACY_LABELS[level].label}</span>
                    <span className="block text-meta text-muted-2">{PRIVACY_LABELS[level].hint}</span>
                  </span>
                </label>
              );
            })}
          </fieldset>

          <fieldset className="mt-6 space-y-2" disabled={state.settings.privacy === "private"}>
            <legend className="text-xs font-semibold uppercase tracking-wide text-muted-2">Share with friends</legend>
            {state.settings.privacy === "private" && <p className="text-meta text-muted-2">Your account is private, so nothing is shared.</p>}
            {ACTIVITY_KINDS.map((kind) => {
              const on = state.settings.share[kind];
              return (
                <label
                  key={kind}
                  className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-border-subtle bg-surface px-4 py-3 has-[:disabled]:opacity-50"
                >
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-foreground">
                      <span aria-hidden="true">{ACTIVITY_LABELS[kind].icon} </span>
                      {ACTIVITY_LABELS[kind].label}
                    </span>
                    <span className="block text-meta text-muted-2">{ACTIVITY_LABELS[kind].hint}</span>
                  </span>
                  <input
                    type="checkbox"
                    role="switch"
                    checked={on}
                    disabled={saving}
                    onChange={() => save({ ...state.settings, share: { ...state.settings.share, [kind]: !on } })}
                    className="h-5 w-5 shrink-0 accent-rival-red"
                    aria-label={`Share ${ACTIVITY_LABELS[kind].label.toLowerCase()}`}
                  />
                </label>
              );
            })}
          </fieldset>

          <div className="mt-6">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-2">Blocked</p>
            {state.blocked.length === 0 ? (
              <p className="mt-2 text-meta text-muted-2">You haven&apos;t blocked anyone.</p>
            ) : (
              <ul className="mt-1 divide-y divide-border-subtle">
                {state.blocked.map((p) => (
                  <li key={p.id} className="flex items-center gap-3 py-2">
                    <Avatar person={p} size={32} />
                    <span className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">{p.name}</span>
                    <button
                      type="button"
                      onClick={() => unblock(p)}
                      className="min-h-9 rounded-full border border-border-subtle px-4 text-xs font-bold text-foreground-secondary"
                    >
                      Unblock
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {message && (
            <p role="status" className={`mt-3 text-sm ${message.error ? "text-amber-400" : "text-emerald-400"}`}>
              {message.text}
            </p>
          )}
        </>
      )}
    </section>
  );
}
