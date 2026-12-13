import { startDayLabel } from "@/app/lib/challengeDates";
import { KAIROS_COPY, challengeStartLine } from "@/app/lib/kairosCopy";

// The small closing line on a challenge that hasn't started: "Your moment starts Monday. Show up."
export function ChallengeStartLine({ challenge }) {
  if (!challenge.upcoming || challenge.ended) return null;
  const day = startDayLabel(challenge);
  if (!day) return null;
  return <p className="mt-10 px-4 text-center text-meta font-semibold text-muted-2">{challengeStartLine(day)}</p>;
}

// The earned-badge banner on a completed challenge: the Kairos line, then what was earned.
export function CompletionBanner({ detail }) {
  return (
    <div className="mt-3 flex items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2">
      <span aria-hidden className="text-meta">🏅</span>
      <span className="min-w-0">
        <span className="block text-meta font-bold text-emerald-400">{KAIROS_COPY.completion}</span>
        <span className="block text-label text-emerald-400/80">{detail}</span>
      </span>
    </div>
  );
}
