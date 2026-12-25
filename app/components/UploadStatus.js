"use client";

import { useSyncExternalStore } from "react";
import { uploadActivity } from "@/app/lib/imageUpload";

// The pill at the top of the screen while any image is being prepared or uploaded (with its
// percentage), and for a few seconds after one fails, so no upload ever fails silently. Fed by
// app/lib/imageUpload.js. It sits above modals (the crop editor) and doesn't block taps.
export default function UploadStatus() {
  const items = useSyncExternalStore(uploadActivity.subscribe, uploadActivity.get, uploadActivity.getServer);
  if (!items.length) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-[max(env(safe-area-inset-top),0.75rem)] z-[200] flex flex-col items-center gap-2 px-4">
      {items.map((a) =>
        a.phase === "error" ? (
          <div
            key={a.id}
            role="alert"
            className="pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-2xl border border-rival-red/40 bg-surface px-4 py-3 shadow-2xl"
            data-testid="upload-error"
          >
            <span className="mt-0.5 text-rival-red" aria-hidden="true">
              ⚠
            </span>
            <p className="min-w-0 flex-1 text-sm font-semibold text-foreground">{a.message}</p>
            <button type="button" onClick={() => uploadActivity.dismiss(a.id)} className="text-xs font-bold text-muted hover:text-foreground" aria-label="Dismiss">
              ✕
            </button>
          </div>
        ) : (
          <div
            key={a.id}
            role="status"
            aria-live="polite"
            className="w-full max-w-sm rounded-2xl border border-border-subtle bg-surface px-4 py-3 shadow-2xl"
            data-testid="upload-progress"
          >
            <div className="flex items-center justify-between gap-3 text-sm font-semibold text-foreground">
              <span>{a.phase === "preparing" ? "Preparing photo…" : `${a.label}…`}</span>
              {a.phase === "uploading" && a.progress != null && <span className="tabular-nums text-muted">{Math.round(a.progress * 100)}%</span>}
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-raised">
              {a.phase === "uploading" && a.progress != null ? (
                <div className="h-full rounded-full bg-rival-red transition-[width] duration-200" style={{ width: `${Math.max(4, a.progress * 100)}%` }} />
              ) : (
                <div className="h-full w-1/3 animate-pulse rounded-full bg-rival-red/60" />
              )}
            </div>
          </div>
        )
      )}
    </div>
  );
}
