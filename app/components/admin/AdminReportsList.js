"use client";

import { useState } from "react";
import Link from "next/link";
import { useReports } from "@/app/lib/ReportsContext";
import { useEvents } from "@/app/lib/EventsContext";
import { authFetch } from "@/app/lib/authFetch";

const KIND_LABELS = {
  event: "Event",
  deal: "Deal",
  app_feedback: "App Feedback",
  activity: "Friends post",
  comment: "Comment",
  member: "Member",
};

const KIND_STYLES = {
  event: "bg-rival-red/15 text-rival-red",
  deal: "bg-emerald-500/15 text-emerald-400",
  app_feedback: "bg-sky-500/15 text-sky-400",
  activity: "bg-amber-500/15 text-amber-400",
  comment: "bg-violet-500/15 text-violet-400",
  member: "bg-fuchsia-500/15 text-fuchsia-400",
};

function formatTimestamp(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export default function AdminReportsList() {
  const { reports, loading, markReviewed } = useReports();
  const { removeEvent } = useEvents();
  // Event ids removed from this screen (so the button shows it's done).
  const [removed, setRemoved] = useState(() => new Set());
  const [removeError, setRemoveError] = useState(null);

  // Moderation: takes a reported event off Explore for everyone, then marks the report reviewed.
  const remove = async (r) => {
    if (!window.confirm(`Remove "${r.itemLabel || "this event"}" from Explore for everyone?`)) return;
    setRemoveError(null);
    const result = await removeEvent(r.itemId);
    if (result?.status !== "ok") return setRemoveError(result?.error || "Couldn't remove the event.");
    setRemoved((prev) => new Set(prev).add(r.itemId));
    markReviewed(r.id);
  };

  // A reported Friends post or comment: taken down for everyone (app/api/social).
  const removeSocial = async (r) => {
    if (!window.confirm(`Remove this ${r.kind === "comment" ? "comment" : "post"} for everyone?`)) return;
    setRemoveError(null);
    const res = await authFetch("/api/social", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "admin_remove", kind: r.kind, id: r.itemId }),
    }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    if (!res?.ok || data.available === false) return setRemoveError(data.error || "Couldn't remove it.");
    setRemoved((prev) => new Set(prev).add(r.itemId));
    markReviewed(r.id);
  };

  const active = reports
    .filter((r) => !r.reviewed)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

  return (
    <div>
      <h1 className="text-xl font-extrabold text-foreground">Reports</h1>
      <p className="mt-1 text-sm text-muted-2">Event/deal reports and app feedback from athletes.</p>

      {removeError && <p className="mt-3 text-sm text-rival-red">{removeError}</p>}

      <div className="mt-4 space-y-3">
        {loading && (
          <p className="rounded-xl border border-border-subtle bg-surface p-4 text-sm text-muted-2">Loading…</p>
        )}

        {!loading && active.length === 0 && (
          <p className="rounded-xl border border-border-subtle bg-surface p-4 text-sm text-muted-2">
            No active reports.
          </p>
        )}

        {active.map((r) => (
          <div key={r.id} className="rounded-xl border border-border-subtle bg-surface p-3">
            <div className="flex items-center justify-between gap-2">
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${KIND_STYLES[r.kind] ?? "bg-surface-raised text-foreground-secondary"}`}>
                {KIND_LABELS[r.kind] ?? r.kind}
              </span>
              <span className="text-[11px] text-muted-2">{formatTimestamp(r.createdAt)}</span>
            </div>

            {r.itemLabel && <p className="mt-2 text-sm font-bold text-foreground">{r.itemLabel}</p>}
            {r.reason && <p className="mt-1 text-xs font-semibold text-foreground-secondary">Reason: {r.reason}</p>}
            {r.details && <p className="mt-1.5 text-sm text-muted">{r.details}</p>}

            {r.screenshotUrl && (
              // eslint-disable-next-line @next/next/no-img-element -- runtime data URL, not a static asset
              <img src={r.screenshotUrl} alt="Attached screenshot" className="mt-2 max-h-40 rounded-lg border border-border-subtle object-contain" />
            )}

            <p className="mt-2 text-[11px] text-muted-2">Reported by {r.reporterEmail || "anonymous"}</p>

            {r.kind === "event" && r.itemId && (
              <div className="mt-3 flex gap-2">
                <Link
                  href={`/explore/events/${encodeURIComponent(r.itemId)}`}
                  className="flex min-h-11 flex-1 items-center justify-center rounded-full border border-border-subtle text-xs font-bold text-foreground-secondary hover:bg-surface-raised"
                >
                  Open event
                </Link>
                <button
                  type="button"
                  disabled={removed.has(r.itemId)}
                  onClick={() => remove(r)}
                  className="min-h-11 flex-1 rounded-full border border-rival-red/50 text-xs font-bold text-rival-red disabled:opacity-50"
                >
                  {removed.has(r.itemId) ? "Removed" : "Remove event"}
                </button>
              </div>
            )}

            {(r.kind === "activity" || r.kind === "comment") && r.itemId && (
              <button
                type="button"
                disabled={removed.has(r.itemId)}
                onClick={() => removeSocial(r)}
                className="mt-3 min-h-11 w-full rounded-full border border-rival-red/50 text-xs font-bold text-rival-red disabled:opacity-50"
              >
                {removed.has(r.itemId) ? "Removed" : r.kind === "comment" ? "Remove comment" : "Remove post"}
              </button>
            )}

            <button
              type="button"
              onClick={() => markReviewed(r.id)}
              className="mt-3 min-h-11 w-full rounded-full border border-border-subtle bg-background text-xs font-bold text-foreground-secondary transition hover:bg-surface-raised"
            >
              Mark as reviewed
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
