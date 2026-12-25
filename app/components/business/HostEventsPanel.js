"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import PostEventForm from "@/app/components/business/PostEventForm";
import { bizCall, formatDay } from "@/app/lib/businessClient";
import { eventFormatLabel } from "@/app/lib/business";
import { formatEventWhen, isEventLive } from "@/app/lib/eventDisplay";
import { SHARE_METHOD_LABELS } from "@/app/lib/eventShare";

const STATUS = {
  pending: ["Waiting for approval", "bg-amber-500/15 text-amber-500"],
  active: ["Live", "bg-emerald-500/15 text-emerald-400"],
  rejected: ["Not approved", "bg-rival-red/15 text-rival-red"],
  removed: ["Removed", "bg-rival-red/15 text-rival-red"],
  ended: ["Ended", "bg-surface-raised text-muted"],
};

function Stat({ label, value }) {
  return (
    <div className="rounded-xl bg-surface-raised px-2 py-1.5 text-center">
      <p className="text-base font-extrabold tabular-nums text-foreground">{value}</p>
      <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-2">{label}</p>
    </div>
  );
}

function EventRow({ e, onEdit, onWithdraw, canEdit }) {
  const status = e.status === "active" && !isEventLive(e) ? "ended" : e.status;
  const [label, cls] = STATUS[status] || STATUS.pending;
  const s = e.stats || { views: 0, appViews: 0, linkViews: 0, shares: 0, sharesByMethod: {} };
  const methods = Object.entries(s.sharesByMethod).sort((a, b) => b[1] - a[1]);
  return (
    <li className="rounded-2xl border border-border-subtle bg-surface p-3" data-testid="host-event">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold text-foreground">{e.title}</p>
          <p className="truncate text-[11px] text-muted-2">
            {eventFormatLabel(e.format)} · {formatEventWhen(e)}
          </p>
        </div>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${cls}`} data-testid="host-event-status">
          {label}
        </span>
      </div>
      {e.reviewNote && (
        <p className="mt-2 rounded-lg bg-surface-raised px-2.5 py-1.5 text-xs text-foreground-secondary" data-testid="host-event-note">
          Kairos: “{e.reviewNote}”
        </p>
      )}
      <div className="mt-2 grid grid-cols-3 gap-2" data-testid="host-event-stats">
        <Stat label="Views" value={s.views} />
        <Stat label="From links" value={s.linkViews} />
        <Stat label="Shares" value={s.shares} />
      </div>
      {methods.length > 0 && (
        <p className="mt-1.5 text-[11px] text-muted-2">Shared by {methods.map(([m, n]) => `${SHARE_METHOD_LABELS[m] || m} ${n}`).join(" · ")}</p>
      )}
      <div className="mt-2 flex gap-2">
        {e.status === "active" && (
          <Link href={`/explore/events/${e.id}`} className="btn btn-secondary btn-sm flex-1">
            View
          </Link>
        )}
        {canEdit && e.status !== "removed" && (
          <button type="button" onClick={() => onEdit(e)} className="btn btn-secondary btn-sm flex-1" data-testid="host-event-edit">
            Edit
          </button>
        )}
        <button type="button" onClick={() => onWithdraw(e)} className="btn btn-secondary btn-sm flex-1 text-rival-red" data-testid="host-event-withdraw">
          {e.status === "active" ? "Take down" : "Withdraw"}
        </button>
      </div>
    </li>
  );
}

// Event Host > My events: submit events for approval, see where each stands, its views and shares.
export default function HostEventsPanel({ feature, businessName, canSubmit }) {
  const [state, setState] = useState({ loading: true, events: [], error: null });
  const [tick, setTick] = useState(0);
  const [editing, setEditing] = useState(null); // null, "new", or an event
  const [notice, setNotice] = useState(null);
  const active = feature.status === "active";
  const canEdit = active && canSubmit;

  useEffect(() => {
    let live = true;
    bizCall("/api/business/events").then((r) => {
      if (live) setState({ loading: false, events: r.events || [], error: r.ok ? null : r.error || "Couldn't load your events." });
    });
    return () => {
      live = false;
    };
  }, [tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);

  const submit = async (fields) => {
    const isEdit = editing && editing !== "new";
    const r = await bizCall("/api/business/events", { method: isEdit ? "PATCH" : "POST", body: isEdit ? { ...fields, id: editing.id } : fields });
    if (!r.ok) return { ok: false, error: r.error || "Couldn't send it. Try again." };
    return { ok: true, event: r.event };
  };

  if (editing) {
    return (
      <div data-testid="host-event-form">
        <button type="button" onClick={() => setEditing(null)} className="mb-3 text-sm font-semibold text-muted hover:text-foreground">
          ← My events
        </button>
        <h2 className="mb-3 text-base font-bold text-foreground">{editing === "new" ? "New event" : "Edit event"}</h2>
        <PostEventForm
          key={editing === "new" ? "new" : editing.id}
          host={{ businessName, initial: editing === "new" ? null : editing, onSubmit: submit }}
          onPosted={() => {
            setEditing(null);
            setNotice("Sent for approval. You'll get a notification when Kairos reviews it.");
            reload();
          }}
        />
      </div>
    );
  }

  return (
    <div className="space-y-3" data-testid="host-events">
      {!active && (
        <p className="rounded-xl border border-rival-red/30 bg-rival-red/10 p-3 text-xs text-foreground-secondary">
          Your Event Host access ended on {formatDay(feature.endsOn)}. You can still see your numbers. Contact Kairos to renew.
        </p>
      )}
      {notice && <p className="rounded-xl bg-emerald-500/10 p-3 text-xs font-semibold text-emerald-400" data-testid="host-notice">{notice}</p>}
      {canEdit && (
        <button type="button" onClick={() => setEditing("new")} className="btn btn-primary w-full" data-testid="host-new-event">
          + New event
        </button>
      )}
      {state.loading ? (
        <p className="text-center text-sm text-muted-2">Loading…</p>
      ) : state.error ? (
        <p className="text-center text-sm text-rival-red">{state.error}</p>
      ) : state.events.length === 0 ? (
        <p className="py-4 text-center text-sm text-muted-2">No events yet. Every event is reviewed by Kairos before it shows on Explore.</p>
      ) : (
        <ul className="space-y-2">
          {state.events.map((e) => (
            <EventRow
              key={e.id}
              e={e}
              canEdit={canEdit}
              onEdit={setEditing}
              onWithdraw={async (ev) => {
                if (!window.confirm(`${ev.status === "active" ? "Take down" : "Withdraw"} “${ev.title}”?`)) return;
                const r = await bizCall("/api/business/events", { method: "DELETE", body: { id: ev.id } });
                if (!r.ok) setNotice(r.error || "Couldn't do that.");
                reload();
              }}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
