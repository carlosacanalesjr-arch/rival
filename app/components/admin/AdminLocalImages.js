"use client";

import { useState, useSyncExternalStore } from "react";
import { findLocalProgramImages, uploadLocalProgramImages, useProgramImagesState } from "@/app/lib/programImages";
import { findLocalSiteImages, siteImagesReady, uploadLocalSiteImages, useSiteImagesState } from "@/app/lib/siteImages";

// How many program images are still saved only in this browser (from before they moved to
// Supabase). A number, so useSyncExternalStore gets a stable snapshot.
// Badge and category images count once their table exists (siteImages.js).
const readCount = () => findLocalProgramImages().length + (siteImagesReady() ? findLocalSiteImages().length : 0);
function subscribeStorage(cb) {
  window.addEventListener("storage", cb);
  return () => window.removeEventListener("storage", cb);
}

// /admin: says when the program_images migration hasn't been run, and offers a one-time upload of
// images saved in this browser. Hidden when there's nothing to say.
export default function AdminLocalImages() {
  const { status } = useProgramImagesState();
  useSiteImagesState(); // re-count once the badge/category images have loaded
  const count = useSyncExternalStore(subscribeStorage, readCount, () => 0);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(null);
  const [result, setResult] = useState(null);

  if (status === "missing") {
    return (
      <div className="mt-4 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-foreground-secondary" data-testid="images-migration">
        <p className="font-bold text-amber-400">Program images are saved on this device only</p>
        <p className="mt-1">
          Run <code className="font-semibold">supabase/migrations/20261230000000_program_images.sql</code> in the Supabase
          SQL Editor so members see your banners and thumbnails on every device. Then come back here to upload the images
          already saved in this browser.
        </p>
      </div>
    );
  }

  if (result) {
    return (
      <div className="mt-4 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-foreground-secondary" data-testid="images-result">
        Uploaded {result.uploaded} image{result.uploaded === 1 ? "" : "s"}
        {result.skipped > 0 && `, skipped ${result.skipped} that already had an image in storage`}
        {result.failed > 0 && `, ${result.failed} failed`}.
        {result.failed > 0 && (
          <button type="button" onClick={() => setResult(null)} className="ml-2 font-bold text-rival-red">
            Try again
          </button>
        )}
      </div>
    );
  }

  if (count === 0 || status !== "ready") return null;

  return (
    <div className="mt-4 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3" data-testid="local-images">
      <p className="text-xs font-bold text-amber-400">
        {count} image{count === 1 ? " is" : "s are"} saved only in this browser
      </p>
      <p className="mt-1 text-xs text-muted">
        Banners and thumbnails you added before images moved to storage. Members can&apos;t see them until they&apos;re
        uploaded. Each keeps its spot, level and crop; a spot that already has an image in storage keeps that one.
      </p>
      <button
        type="button"
        onClick={async () => {
          setBusy(true);
          const programCount = findLocalProgramImages().length;
          const total = programCount + findLocalSiteImages().length;
          const a = await uploadLocalProgramImages((done) => setProgress(`${done + 1} of ${total}`));
          const b = await uploadLocalSiteImages((done) => setProgress(`${done + 1} of ${total}`), programCount, total);
          const out = { uploaded: a.uploaded + b.uploaded, skipped: a.skipped + b.skipped, failed: a.failed + b.failed };
          setBusy(false);
          setProgress(null);
          setResult(out);
        }}
        disabled={busy}
        className="mt-2 rounded-full bg-rival-red px-3.5 py-1.5 text-xs font-bold text-white disabled:opacity-60"
      >
        {busy ? `Uploading${progress ? ` ${progress}` : ""}…` : "Upload my saved images"}
      </button>
    </div>
  );
}
