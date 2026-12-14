"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/app/lib/AuthContext";
import { useChallenges } from "@/app/lib/ChallengesContext";
import ChallengeJoinButton from "@/app/components/ChallengeJoinButton";
import { inLinkedChallenge, linkForProgram, suggestedChallenges } from "@/app/lib/programChallengeLinks";
import { dismissSuggestion, suggestionDismissed } from "@/app/lib/programChallengePrompts";

function Sheet({ labelledBy, children }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center" role="dialog" aria-modal="true" aria-labelledby={labelledBy}>
      <div className="w-full max-w-md rounded-t-2xl border border-border-subtle bg-surface p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:rounded-2xl">
        {children}
      </div>
    </div>
  );
}

// "Want to compete while you train?" on a program's training page, for a member who started a
// program linked to challenges (programChallengeLinks.js) and isn't in any of them. Lists the
// challenges they can join, each with the normal Join button (it joins and opens the challenge's
// page, like everywhere else). Two "Not now"s and it stops for this program.
export function ProgramChallengeSuggestion({ program }) {
  const { user } = useAuth();
  const { challenges, loaded } = useChallenges();
  const link = linkForProgram(program, Boolean(user?.isTrainer));
  const suggestions = link ? suggestedChallenges(link, challenges) : [];
  const eligible =
    Boolean(user && link && loaded && program.joined) && !inLinkedChallenge(link, challenges) && suggestions.length > 0;

  // { key, show } once the "Not now" count is read for this member and program.
  const [decision, setDecision] = useState(null);
  const [closed, setClosed] = useState(false);
  const key = `${user?.id}:${program.id}`;

  useEffect(() => {
    if (!eligible) return;
    let cancelled = false;
    suggestionDismissed(user.id, program.id).then((dismissed) => {
      if (!cancelled) setDecision({ key, show: !dismissed });
    });
    return () => {
      cancelled = true;
    };
  }, [eligible, key, user?.id, program.id]);

  if (!eligible || closed || decision?.key !== key || !decision.show) return null;

  const notNow = () => {
    setClosed(true);
    dismissSuggestion(user.id, program.id);
  };

  return (
    <Sheet labelledBy="challenge-suggestion-title">
      <h3 id="challenge-suggestion-title" className="text-lg font-extrabold text-foreground">
        {link.suggestionTitle}
      </h3>
      <p className="mt-1 text-sm text-muted">{link.suggestionText}</p>
      <ul className="mt-4 divide-y divide-border-subtle rounded-xl border border-border-subtle">
        {suggestions.map((c) => (
          <li key={c.id} className="flex items-center gap-3 px-3 py-3">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-bold text-foreground">{c.title}</span>
              <span className="block text-meta text-muted-2">
                {c.dateRange || `${c.startDate} – ${c.endDate}`}
                {c.upcoming ? ` · Starts ${c.startLabel}` : ""}
              </span>
            </span>
            <ChallengeJoinButton challenge={c} size="sm" className="shrink-0" />
          </li>
        ))}
      </ul>
      <button type="button" onClick={notNow} className="btn btn-secondary mt-4 w-full">
        Not now
      </button>
    </Sheet>
  );
}

// "Nice work! Log this run for your challenge?" after checking off a workout. "Log run" opens the
// challenge's log form with today's date filled in; the member still enters the miles and adds
// the photo. Nothing is logged for them. `prompt`: { link, challengeId }.
export function ProgramLogPrompt({ prompt, onClose }) {
  const router = useRouter();
  if (!prompt) return null;
  return (
    <Sheet labelledBy="program-log-title">
      <h3 id="program-log-title" className="text-lg font-extrabold text-foreground">
        {prompt.link.reminderText}
      </h3>
      <div className="mt-5 flex gap-2">
        <button type="button" onClick={onClose} className="btn btn-secondary flex-1">
          Later
        </button>
        <button
          type="button"
          onClick={() => router.push(`/challenges/${encodeURIComponent(prompt.challengeId)}?submit=1`)}
          className="btn btn-primary flex-1"
        >
          {prompt.link.reminderButton}
        </button>
      </div>
    </Sheet>
  );
}
