"use client";

import { useAuth } from "@/app/lib/AuthContext";
import { setViewAsMember } from "@/app/lib/viewAsMember";

// The small "Admin preview" label on anything members can't see yet (a category or feature that
// hasn't launched, a draft or hidden challenge). Only trainer/admin accounts ever see it, and not
// while "View as member" is on. `detail`: why members can't see it ("Draft", "Coming Soon"...).
export default function AdminPreviewBadge({ detail, className = "" }) {
  const { user } = useAuth();
  if (!user?.isTrainer) return null;
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full border border-sky-400/40 bg-sky-500/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-sky-300 ${className}`}
      title="Members can't see this yet"
      data-testid="admin-preview"
    >
      Admin preview{detail ? ` · ${detail}` : ""}
    </span>
  );
}

// The bar at the top of every page while a trainer has "View as member" on, with the way back.
export function ViewAsMemberBanner() {
  const { user } = useAuth();
  if (!user?.viewingAsMember) return null;
  return (
    <div className="flex items-center justify-center gap-3 bg-amber-400 px-4 py-1.5 text-[12px] font-bold text-black" data-testid="view-as-member-banner">
      <span>Viewing as a member</span>
      <button type="button" onClick={() => setViewAsMember(false)} className="rounded-full bg-black/85 px-2.5 py-0.5 text-[11px] text-amber-300">
        Back to admin view
      </button>
    </div>
  );
}
