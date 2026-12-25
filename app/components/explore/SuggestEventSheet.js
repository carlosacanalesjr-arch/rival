"use client";

import { useState } from "react";
import { authFetch } from "@/app/lib/authFetch";

const inputClass =
  "min-h-11 w-full rounded-xl border border-border-subtle bg-background px-3 text-sm text-foreground placeholder:text-muted-3 focus:border-rival-red focus:outline-none";

// Explore > "Suggest an event": a member tells Kairos about an event. It goes only to the admin's
// list (Admin > Partners > Suggestions) and is never shown to members.
export default function SuggestEventSheet({ onClose }) {
  const [form, setForm] = useState({ name: "", date: "", location: "", link: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [sent, setSent] = useState(false);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const ready = form.name.trim() && form.date && form.location.trim();

  const submit = async (e) => {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await authFetch("/api/events/suggest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok) setSent(true);
      else setError(body.error || "Couldn't send it. Try again.");
    } catch {
      setError("Couldn't reach Kairos. Check your connection.");
    }
    setBusy(false);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center" onClick={onClose}>
      <div
        role="dialog"
        aria-label="Suggest an event"
        className="w-full max-w-md rounded-t-2xl bg-surface p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
        data-testid="suggest-event-sheet"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-foreground">Suggest an event</h2>
            <p className="mt-0.5 text-meta text-muted-2">Know a race, competition or fitness event? Tell us and we&apos;ll take a look.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="flex h-10 w-10 shrink-0 items-center justify-center text-muted hover:text-foreground">
            ✕
          </button>
        </div>
        {sent ? (
          <div className="py-6 text-center" data-testid="suggest-event-sent">
            <p className="text-2xl" aria-hidden="true">🙌</p>
            <p className="mt-2 text-sm font-bold text-foreground">Thanks! Kairos will review it.</p>
            <p className="mt-1 text-meta text-muted-2">If it&apos;s a fit, it shows up on Explore.</p>
            <button type="button" onClick={onClose} className="btn btn-primary mt-4 w-full">
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={submit} className="mt-3 space-y-3">
            <input value={form.name} onChange={set("name")} maxLength={120} placeholder="Event name" aria-label="Event name" className={inputClass} data-testid="suggest-name" />
            <input type="date" value={form.date} onChange={set("date")} aria-label="Date" className={inputClass} data-testid="suggest-date" />
            <input value={form.location} onChange={set("location")} maxLength={160} placeholder="Location (city or venue)" aria-label="Location" className={inputClass} data-testid="suggest-location" />
            <input type="url" value={form.link} onChange={set("link")} maxLength={1000} placeholder="Link (optional) https://…" aria-label="Link" className={inputClass} data-testid="suggest-link" />
            {error && <p className="text-xs text-rival-red">{error}</p>}
            <button type="submit" disabled={!ready || busy} className="btn btn-primary w-full" data-testid="suggest-submit">
              {busy ? "Sending…" : "Send suggestion"}
            </button>
            <p className="text-center text-[11px] text-muted-2">Only Kairos sees suggestions.</p>
          </form>
        )}
      </div>
    </div>
  );
}
