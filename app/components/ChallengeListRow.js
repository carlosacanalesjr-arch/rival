"use client";

import CategoryIcon from "@/app/components/CategoryIcon";
import { ChallengeProgress, whenLabel } from "@/app/components/ChallengeCards";
import AdminPreviewBadge from "@/app/components/AdminPreviewBadge";
import ChallengeJoinButton from "@/app/components/ChallengeJoinButton";
import { LENGTH_FILTERS, TYPE_FILTERS, challengeLength, challengeType, memberHiddenReason, pinRank } from "@/app/lib/challengeLayout";

const TYPE_LABEL = Object.fromEntries(TYPE_FILTERS.map((t) => [t.key, t.label]));
const LENGTH_LABEL = Object.fromEntries(LENGTH_FILTERS.map((t) => [t.key, t.label]));

export function ComingSoonBadge() {
  return <span className="shrink-0 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-400">Coming Soon</span>;
}

// One challenge as a compact row: icon, name, when + joined count, type/length tags, and a Joined
// tag. Tapping opens the challenge. `progress`: the member's progress under it (My Challenges).
// `action`: a Join button (or a Joined tag) on the right instead of the tag (a category's page).
// A movement with formats (challengeFormats.js) shows its formats as chips and opens the picker.
// Every row is the same height, whatever it shows. Used on the Challenges page, a category's page
// and in the challenge menu (/challenges/browse).
export default function ChallengeListRow({ c, onOpen, progress = false, action = false }) {
  const type = challengeType(c);
  const length = challengeLength(c);
  const hiddenReason = memberHiddenReason(c);
  return (
    <li className="flex min-h-[76px] min-w-0 items-center rounded-2xl border border-border-subtle bg-surface" data-testid="challenge-row" data-challenge-id={c.id}>
      <button type="button" onClick={() => onOpen(c.id)} className="flex min-w-0 flex-1 items-center gap-3 self-stretch px-3.5 py-3 text-left" data-testid="browse-result">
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
          ) : c.formatOptions ? (
            // A movement with formats: its formats as chips (joined ones marked).
            <span className="mt-1 flex flex-wrap gap-1" data-testid="format-chips">
              {c.formatOptions.map((f) => (
                <span
                  key={f.id}
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${f.joined ? "bg-emerald-500/15 text-emerald-400" : "bg-surface-raised text-muted"}`}
                >
                  {f.short}
                </span>
              ))}
              {hiddenReason && <AdminPreviewBadge detail={hiddenReason} />}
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
        {c.joined && !progress && !action && <JoinedTag />}
      </button>
      {action && (
        <span className="shrink-0 pr-3" data-testid="row-status">
          {c.formatOptions ? (
            // Formats are joined one by one on the challenge's page.
            <button
              type="button"
              onClick={() => onOpen(c.id)}
              className="min-w-[4.5rem] rounded-full border border-border-subtle px-3 py-1.5 text-meta font-semibold text-foreground"
            >
              {c.joinedFormats ? `${c.joinedFormats}/${c.formatOptions.length} joined` : `${c.formatOptions.length} formats`}
            </button>
          ) : c.joined ? (
            <JoinedTag />
          ) : (
            <ChallengeJoinButton challenge={c} size="sm" compact className="min-w-[4.5rem]" />
          )}
        </span>
      )}
    </li>
  );
}

function JoinedTag() {
  return <span className="shrink-0 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold uppercase text-emerald-400">Joined</span>;
}
