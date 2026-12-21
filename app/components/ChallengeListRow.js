"use client";

import CategoryIcon from "@/app/components/CategoryIcon";
import { ChallengeProgress, whenLabel } from "@/app/components/ChallengeCards";
import AdminPreviewBadge from "@/app/components/AdminPreviewBadge";
import { LENGTH_FILTERS, TYPE_FILTERS, challengeLength, challengeType, memberHiddenReason, pinRank } from "@/app/lib/challengeLayout";

const TYPE_LABEL = Object.fromEntries(TYPE_FILTERS.map((t) => [t.key, t.label]));
const LENGTH_LABEL = Object.fromEntries(LENGTH_FILTERS.map((t) => [t.key, t.label]));

export function ComingSoonBadge() {
  return <span className="shrink-0 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-400">Coming Soon</span>;
}

// One challenge as a compact row: icon, name, when + joined count, type/length tags, and a Joined
// tag. Tapping opens the challenge. `progress`: the member's progress under it (My Challenges).
// Used on the Challenges page and in the challenge menu (/challenges/browse).
export default function ChallengeListRow({ c, onOpen, progress = false }) {
  const type = challengeType(c);
  const length = challengeLength(c);
  const hiddenReason = memberHiddenReason(c);
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(c.id)}
        className="flex w-full items-center gap-3 rounded-2xl border border-border-subtle bg-surface px-3.5 py-3 text-left"
        data-testid="browse-result"
      >
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rival-red/10 text-rival-red">
          <CategoryIcon category={c.category} size={20} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-body font-semibold text-foreground">{c.title}</span>
          <span className="block truncate text-meta text-muted-2">
            {c.ended ? `Ended ${c.endDate}` : whenLabel(c)} · {c.participants.toLocaleString()} joined
          </span>
          {progress && hiddenReason && (
            <span className="mt-1 flex">
              <AdminPreviewBadge detail={hiddenReason} />
            </span>
          )}
          {progress ? (
            <span className="block">
              <ChallengeProgress c={c} />
            </span>
          ) : (
            <span className="mt-1 flex flex-wrap gap-1.5">
              <span className="rounded-full bg-surface-raised px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-muted">{TYPE_LABEL[type]}</span>
              {length && <span className="rounded-full bg-surface-raised px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-muted">{LENGTH_LABEL[length]}</span>}
              {pinRank(c) >= 0 && <span className="rounded-full bg-rival-red/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-rival-red">Featured</span>}
              {hiddenReason && <AdminPreviewBadge detail={hiddenReason} />}
            </span>
          )}
        </span>
        {c.joined && !progress && <span className="shrink-0 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold uppercase text-emerald-400">Joined</span>}
      </button>
    </li>
  );
}
