"use client";

import { PROOF_KINDS, formatActivityDate } from "@/app/lib/challengeProof";

// The anti-cheating details (app/lib/challengeProof.js) of one submission, for judges and the
// admin: the kind of proof, the one-time code to look for in it, an app screenshot's activity date
// and any duplicate photo/video found. `item` is a result, a logged run or a training log.
export function proofLine(item) {
  if (!item) return null;
  const parts = [];
  if (item.proofKind === "video") parts.push("Video");
  else if (PROOF_KINDS[item.proofKind]) parts.push(PROOF_KINDS[item.proofKind].label);
  if (item.activityDate) parts.push(`activity date ${formatActivityDate(item.activityDate)}`);
  return parts.length ? parts.join(" · ") : null;
}

const duplicateText = (dups) => `Duplicate check: the ${[...new Set(dups.map((d) => d.media))].join(" and ")} matched another submission.`;

export default function ProofDetails({ item, video = false, compact = false }) {
  if (!item) return null;
  const line = proofLine(item);
  const where = video || item.proofKind === "video" ? "in the video" : "in the photo";
  if (compact) {
    return (
      <span className="mt-0.5 block text-center text-[10px] leading-tight text-muted-2">
        {item.proofCode && (
          <>
            Code <span className="font-mono font-bold tracking-wider text-foreground">{item.proofCode}</span>
          </>
        )}
        {item.proofKind === "screenshot" && "Screenshot"}
        {item.duplicateMedia?.length > 0 && <span className="block font-semibold text-amber-400">Duplicate</span>}
      </span>
    );
  }
  return (
    <>
      {line && <p className="mt-1 text-xs text-muted">{line}</p>}
      {item.proofCode && (
        <p className="mt-1 text-xs text-muted">
          Code to look for {where}: <span className="font-mono font-bold tracking-widest text-foreground">{item.proofCode}</span>
        </p>
      )}
      {item.duplicateMedia?.length > 0 && <p className="mt-1 text-xs font-semibold text-amber-400">{duplicateText(item.duplicateMedia)}</p>}
    </>
  );
}
