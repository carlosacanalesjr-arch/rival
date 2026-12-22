"use client";

import { useState } from "react";
import { socialPost } from "@/app/lib/socialClient";

// Small pieces the Friends feed and Settings share.

export function Avatar({ person, size = 40 }) {
  const initials = (person?.name || "?")
    .replace(/^@/, "")
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  return person?.avatarUrl ? (
    // eslint-disable-next-line @next/next/no-img-element -- member photo from storage
    <img
      src={person.avatarUrl}
      alt=""
      width={size}
      height={size}
      className="shrink-0 rounded-full object-cover"
      style={{ width: size, height: size }}
    />
  ) : (
    <span
      aria-hidden="true"
      className="flex shrink-0 items-center justify-center rounded-full bg-surface-raised text-xs font-bold text-foreground-secondary"
      style={{ width: size, height: size }}
    >
      {initials}
    </span>
  );
}

const RELATION_LABEL = { following: "Following", requested: "Requested", none: "Follow" };

// Follow / Requested / Following. Tapping Requested or Following undoes it.
export function FollowButton({ person, onChange }) {
  const [relation, setRelation] = useState(person.relation || "none");
  const [busy, setBusy] = useState(false);
  const toggle = async () => {
    setBusy(true);
    const result = await socialPost(relation === "none" ? "follow" : "unfollow", { userId: person.id });
    setBusy(false);
    if (result.ok && result.relation) {
      setRelation(result.relation);
      onChange?.(result.relation);
    }
  };
  const solid = relation === "none";
  return (
    <button
      type="button"
      onClick={toggle}
      disabled={busy}
      aria-label={`${RELATION_LABEL[relation]} ${person.name}`}
      className={`min-h-9 shrink-0 rounded-full px-4 text-xs font-bold disabled:opacity-50 ${
        solid ? "bg-rival-red text-white" : "border border-border-subtle text-foreground-secondary"
      }`}
    >
      {relation === "none" && person.privacy && person.privacy !== "public" ? "Request" : RELATION_LABEL[relation]}
    </button>
  );
}

export function PersonRow({ person, children }) {
  return (
    <li className="flex items-center gap-3 py-2">
      <Avatar person={person} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-foreground">{person.name}</p>
        <p className="truncate text-meta text-muted-2">
          {person.why || person.homeGym || (person.sports || []).join(" · ") || (person.username ? `@${person.username}` : "")}
        </p>
      </div>
      {children}
    </li>
  );
}

export function Sheet({ children, onClose, label }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center" onClick={onClose}>
      <div
        role="dialog"
        aria-label={label}
        className="w-full max-w-md space-y-1 rounded-t-2xl bg-surface p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </div>
  );
}

export function SheetButton({ children, onClick, danger, disabled = false }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`min-h-12 w-full rounded-xl px-4 text-sm font-semibold hover:bg-surface-raised disabled:opacity-50 ${danger ? "text-rival-red" : "text-foreground"}`}
    >
      {children}
    </button>
  );
}

export function Confirm({ title, body, confirmLabel, busy, onConfirm, onCancel }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-6" onClick={onCancel}>
      <div
        role="alertdialog"
        aria-label={title}
        className="w-full max-w-xs rounded-2xl bg-surface p-5 text-center"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="text-base font-bold text-foreground">{title}</h3>
        <p className="mt-1.5 text-sm text-muted">{body}</p>
        <div className="mt-5 flex gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="min-h-11 flex-1 rounded-full border border-border-subtle text-sm font-semibold text-foreground"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className="min-h-11 flex-1 rounded-full bg-rival-red text-sm font-bold text-white disabled:opacity-50"
          >
            {busy ? "…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
