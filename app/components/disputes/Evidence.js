"use client";

// A disputed result's evidence, for judges (app/judging) and the admin (/admin/disputes): every
// logged run's photo for Running, the video for competitive Strength, otherwise the result photo.
export default function Evidence({ evidence, unit }) {
  if (!evidence) return <p className="text-xs text-muted-2">The evidence for this result is no longer available.</p>;
  return (
    <div>
      <p className="text-sm font-extrabold text-foreground">
        {evidence.scoreText || (
          <>
            {evidence.score?.toLocaleString?.() ?? evidence.score}
            <span className="ml-1 text-[11px] font-normal text-muted-2">{unit}</span>
          </>
        )}
      </p>
      {/* HYROX machine tests: the code that should be on screen or said in the video. */}
      {evidence.proofCode && (
        <p className="mt-1 text-xs text-muted">
          Code to look for in the video: <span className="font-mono font-bold tracking-widest text-foreground">{evidence.proofCode}</span>
        </p>
      )}
      {evidence.duplicateMedia?.length > 0 && (
        <p className="mt-1 text-xs font-semibold text-amber-400">
          Duplicate check: the {[...new Set(evidence.duplicateMedia.map((d) => d.media))].join(" and ")} matched another submission.
        </p>
      )}
      {evidence.runs?.length > 0 ? (
        <div className="mt-2">
          <p className="text-[10px] font-bold uppercase tracking-wide text-muted-2">
            {evidence.runs.length} logged session{evidence.runs.length === 1 ? "" : "s"}
          </p>
          <div className="mt-1.5 grid grid-cols-3 gap-2">
            {evidence.runs.map((run) => (
              <a key={run.photoUrl} href={run.photoUrl} target="_blank" rel="noreferrer" className="block">
                {/* eslint-disable-next-line @next/next/no-img-element -- runtime user upload served by /api/challenges/photo */}
                <img
                  src={run.photoUrl}
                  alt={`Log of ${run.miles.toLocaleString()} ${unit || "mi"}`}
                  className="aspect-square w-full rounded-lg border border-border-subtle bg-background object-cover"
                />
                <span className="mt-0.5 block text-center text-[10px] text-muted-2">
                  {run.miles.toLocaleString()} {unit || "mi"} · {new Date(run.at).toLocaleDateString()}
                </span>
              </a>
            ))}
          </div>
        </div>
      ) : evidence.videoUrl !== undefined ? (
        evidence.videoUrl ? (
          <>
            <video src={evidence.videoUrl} controls playsInline preload="metadata" className="mt-2 max-h-72 w-full rounded-lg border border-border-subtle bg-black" />
            {/* HYROX machine tests have a photo of the final monitor screen too. */}
            {evidence.photoUrl && (
              <a href={evidence.photoUrl} target="_blank" rel="noreferrer" className="mt-2 block">
                {/* eslint-disable-next-line @next/next/no-img-element -- runtime user upload served by /api/challenges/photo */}
                <img src={evidence.photoUrl} alt="Monitor photo" className="max-h-56 w-full rounded-lg border border-border-subtle bg-background object-contain" />
              </a>
            )}
          </>
        ) : (
          <p className="mt-2 rounded-lg border border-dashed border-border-subtle p-3 text-center text-xs text-muted-2">Video unavailable.</p>
        )
      ) : evidence.photoUrl ? (
        <a href={evidence.photoUrl} target="_blank" rel="noreferrer" className="mt-2 block">
          {/* eslint-disable-next-line @next/next/no-img-element -- runtime user upload served by /api/challenges/photo */}
          <img src={evidence.photoUrl} alt="Proof photo" className="max-h-56 w-full rounded-lg border border-border-subtle bg-background object-contain" />
        </a>
      ) : (
        <p className="mt-2 text-xs text-muted-2">No proof attached.</p>
      )}
    </div>
  );
}
