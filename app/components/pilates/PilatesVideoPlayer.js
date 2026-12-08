"use client";

import { useState } from "react";
import { useMedia } from "@/app/lib/MediaContext";
import { useAuth } from "@/app/lib/AuthContext";
import { parseVideoUrl } from "@/app/lib/pilates/pilatesContent";

function PlayIcon() {
  return (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="currentColor">
      <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z" />
    </svg>
  );
}

// The class video. Like the exercise video links elsewhere (VideoLinkField), the link is stored
// in MediaContext and only a trainer can add, change, or remove it; members just watch.
// YouTube and Vimeo links play inline, direct video files use the browser's player, and any
// other link opens in a new tab.
export default function PilatesVideoPlayer({ mediaKey, title }) {
  const { videoUrl, setVideoUrl, removeVideoUrl } = useMedia(mediaKey);
  const { user } = useAuth();
  const isTrainer = Boolean(user?.isTrainer);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [invalid, setInvalid] = useState(false);

  const parsed = videoUrl ? parseVideoUrl(videoUrl) : null;

  const save = () => {
    const trimmed = draft.trim();
    if (!trimmed) {
      removeVideoUrl();
      setEditing(false);
      return;
    }
    if (!parseVideoUrl(trimmed)) {
      setInvalid(true);
      return;
    }
    setVideoUrl(trimmed);
    setEditing(false);
  };

  let player;
  if (parsed?.kind === "iframe") {
    player = (
      <iframe
        src={parsed.src}
        title={title || "Class video"}
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
        className="h-full w-full"
      />
    );
  } else if (parsed?.kind === "video") {
    player = <video src={parsed.src} controls playsInline className="h-full w-full bg-black" />;
  } else if (parsed?.kind === "link") {
    player = (
      <a
        href={parsed.src}
        target="_blank"
        rel="noopener noreferrer"
        className="flex h-full w-full flex-col items-center justify-center gap-2 text-white"
      >
        <span className="flex h-14 w-14 items-center justify-center rounded-full bg-rival-red">
          <PlayIcon />
        </span>
        <span className="text-xs font-bold">Watch class video</span>
      </a>
    );
  } else {
    player = (
      <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-white/70">
        <span className="flex h-14 w-14 items-center justify-center rounded-full border border-white/25">
          <PlayIcon />
        </span>
        <span className="text-xs font-semibold">Class video coming soon</span>
      </div>
    );
  }

  return (
    <div>
      <div className="aspect-video w-full overflow-hidden bg-black">{player}</div>

      {isTrainer && (
        <div className="px-4 pt-2">
          {editing ? (
            <div>
              <div className="flex items-center gap-1.5">
                <input
                  type="url"
                  inputMode="url"
                  value={draft}
                  onChange={(e) => {
                    setDraft(e.target.value);
                    setInvalid(false);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") save();
                    if (e.key === "Escape") setEditing(false);
                  }}
                  placeholder="Paste YouTube, Vimeo, or video file URL"
                  autoFocus
                  className="min-w-0 flex-1 rounded-lg border border-border-subtle bg-background px-2 py-1.5 text-xs text-foreground-secondary outline-none focus:border-rival-red"
                />
                <button type="button" onClick={save} className="shrink-0 text-xs font-bold text-rival-red">
                  Save
                </button>
                <button type="button" onClick={() => setEditing(false)} className="shrink-0 text-xs text-muted-2">
                  Cancel
                </button>
              </div>
              {invalid && <p className="mt-1 text-[11px] text-rival-red">Enter a full http(s) link.</p>}
            </div>
          ) : (
            <div className="flex items-center gap-3 text-[11px]">
              <span className="font-bold text-amber-400">Trainer</span>
              <button
                type="button"
                onClick={() => {
                  setDraft(videoUrl || "");
                  setInvalid(false);
                  setEditing(true);
                }}
                className="font-semibold text-muted-2 hover:text-foreground-secondary"
              >
                {videoUrl ? "Edit video link" : "Add video link"}
              </button>
              {videoUrl && (
                <button type="button" onClick={removeVideoUrl} className="font-semibold text-muted-2 hover:text-foreground-secondary">
                  Remove
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
