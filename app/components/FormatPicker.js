"use client";

import Link from "next/link";
import { useChallenges } from "@/app/lib/ChallengesContext";
import { formatSiblings, isFormatOff } from "@/app/lib/challengeFormats";

// The format picker on a challenge's page (app/lib/challengeFormats.js): one tab per format of the
// movement this month ("30 seconds | 1 minute"). Each format is its own challenge (its own
// leaderboard, points and attempts), so a tab opens that format; members join any or all of them.
// Formats the admin switched off are left out, unless the member is already in one.
export default function FormatPicker({ challenge }) {
  const { challenges } = useChallenges();
  if (!challenge.formatGroup) return null;
  const options = formatSiblings(
    challenge,
    challenges.filter((c) => c.id === challenge.id || !isFormatOff(c) || c.joined)
  );
  if (options.length < 2) return null;
  return (
    <div className="mt-4" data-testid="format-picker">
      <p className="text-label uppercase text-muted-2">Format</p>
      <div role="tablist" aria-label="Format" className="mt-1.5 flex flex-wrap gap-1.5">
        {options.map((o) => {
          const active = o.id === challenge.id;
          return (
            <Link
              key={o.id}
              href={`/challenges/${o.id}`}
              replace
              scroll={false}
              role="tab"
              aria-selected={active}
              data-testid="format-option"
              className={`flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-meta font-semibold transition ${
                active ? "border-rival-red bg-rival-red text-white" : "border-border-subtle bg-surface text-foreground-secondary hover:text-foreground"
              }`}
            >
              {o.formatGroup.label}
              {o.joined && <span className={`h-1.5 w-1.5 rounded-full ${active ? "bg-white" : "bg-emerald-400"}`} aria-label="joined" />}
            </Link>
          );
        })}
      </div>
      <p className="mt-1.5 text-meta text-muted-2">
        {challenge.liftLog ? "Each rep max has its own log and PR history. Join any or all of them." : "Each format has its own leaderboard and points. Join any or all of them."}
      </p>
    </div>
  );
}
