"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import ReportModal from "@/app/components/explore/ReportModal";
import {
  blockUser,
  deleteStory,
  fetchViewCount,
  markStoryViewed,
  removeMyTag,
  reportStory,
  timeAgo,
} from "@/app/lib/stories";

const IMAGE_SECONDS = 5;
const HOLD_MS = 220;
const LOCATION_ICON = { gym: "🏋️", park: "🌳", city: "📍" };

// Full-screen story viewer. Tap the right side (or →) to advance, left side (or ←) to go back,
// press and hold to pause. Photos show for 5s, videos for their length; at the end of someone's
// stories it moves on to the next person, and closes after the last.
export default function StoryViewer({ groups: initialGroups, startGroup, myId, onClose, onStoryViewed, onChanged }) {
  // Snapshot so tag removals / deletions here don't reshuffle what's on screen.
  const [groups, setGroups] = useState(initialGroups);
  const [gi, setGi] = useState(startGroup);
  const [si, setSi] = useState(() => {
    const first = initialGroups[startGroup].stories.findIndex((s) => !s.viewed);
    return first === -1 ? 0 : first;
  });
  const [progress, setProgress] = useState(0);
  const [ready, setReady] = useState(false);
  const [held, setHeld] = useState(false);
  const [sheet, setSheet] = useState(null); // null | "menu" | "report" | "block" | "delete"
  const [muted, setMuted] = useState(false);
  const [notice, setNotice] = useState("");
  const [viewCount, setViewCount] = useState(null);
  const [busy, setBusy] = useState(false);
  const videoRef = useRef(null);
  const pressRef = useRef(null);
  const elapsedRef = useRef(0);

  const group = groups[gi];
  const story = group?.stories[si];
  const paused = held || sheet !== null || !ready;
  const isOwn = story?.user_id === myId;
  const amTagged = story?.tags.some((t) => t.userId === myId);

  const goTo = useCallback((nextGi, nextSi) => {
    setGi(nextGi);
    setSi(nextSi);
    setProgress(0);
    elapsedRef.current = 0;
    setReady(false);
    setViewCount(null);
  }, []);

  const next = useCallback(() => {
    if (si + 1 < group.stories.length) goTo(gi, si + 1);
    else if (gi + 1 < groups.length) {
      const first = groups[gi + 1].stories.findIndex((s) => !s.viewed);
      goTo(gi + 1, first === -1 ? 0 : first);
    } else onClose();
  }, [gi, si, group, groups, goTo, onClose]);

  const prev = useCallback(() => {
    if (si > 0) goTo(gi, si - 1);
    else if (gi > 0) goTo(gi - 1, groups[gi - 1].stories.length - 1);
    else goTo(gi, 0);
  }, [gi, si, groups, goTo]);

  useEffect(() => {
    if (!story || !isOwn) return;
    let cancelled = false;
    fetchViewCount(story.id)
      .then((n) => !cancelled && setViewCount(n))
      .catch(console.error);
    return () => {
      cancelled = true;
    };
  }, [story, isOwn]);

  // Photo timer. Elapsed time lives in a ref so pausing (hold, menus) resumes where it left off.
  useEffect(() => {
    if (!story || story.media_type !== "image" || paused) return;
    let last = performance.now();
    let frame;
    const tick = (now) => {
      elapsedRef.current += (now - last) / 1000;
      last = now;
      const p = Math.min(1, elapsedRef.current / IMAGE_SECONDS);
      setProgress(p);
      if (p >= 1) next();
      else frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [story, paused, next]);

  // Video play/pause follows the paused state. Autoplay with sound can be refused (no recent
  // gesture); fall back to muted rather than a frozen story.
  useEffect(() => {
    const v = videoRef.current;
    if (!v || story?.media_type !== "video") return;
    if (paused && ready) v.pause();
    else if (!paused) {
      v.play().catch(() => {
        v.muted = true;
        setMuted(true);
        v.play().catch(console.error);
      });
    }
  }, [paused, ready, story]);

  useEffect(() => {
    const onKey = (e) => {
      if (sheet) return;
      if (e.key === "ArrowRight") next();
      else if (e.key === "ArrowLeft") prev();
      else if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [next, prev, onClose, sheet]);

  useEffect(() => {
    const original = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = original;
    };
  }, []);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), 2500);
    return () => clearTimeout(t);
  }, [notice]);

  if (!story) return null;

  // Media loaded and on screen: start the clock and record the view.
  const onShown = () => {
    setReady(true);
    if (story.viewed) return;
    markStoryViewed(myId, story.id);
    onStoryViewed(story.id);
    setGroups((gs) =>
      gs.map((g, i) =>
        i !== gi ? g : { ...g, stories: g.stories.map((s) => (s.id === story.id ? { ...s, viewed: true } : s)) }
      )
    );
  };

  const onPointerDown = (e) => {
    pressRef.current = { at: Date.now(), x: e.clientX, width: e.currentTarget.getBoundingClientRect() };
    setHeld(true);
  };
  const onPointerUp = () => {
    const press = pressRef.current;
    pressRef.current = null;
    setHeld(false);
    if (!press || Date.now() - press.at > HOLD_MS) return;
    const { left, width } = press.width;
    if (press.x - left < width * 0.3) prev();
    else next();
  };
  const onPointerCancel = () => {
    pressRef.current = null;
    setHeld(false);
  };

  const removeStoryLocally = (storyId) => {
    const remaining = group.stories.filter((s) => s.id !== storyId);
    if (!remaining.length) {
      onClose();
      return;
    }
    setGroups((gs) => gs.map((g, i) => (i === gi ? { ...g, stories: remaining } : g)));
    goTo(gi, Math.min(si, remaining.length - 1));
  };

  const handleDelete = async () => {
    setBusy(true);
    try {
      await deleteStory(story);
      setSheet(null);
      removeStoryLocally(story.id);
      onChanged();
    } catch (err) {
      console.error(err);
      setNotice("Couldn't delete the story. Try again.");
      setSheet(null);
    } finally {
      setBusy(false);
    }
  };

  const handleBlock = async () => {
    setBusy(true);
    try {
      await blockUser(myId, story.user_id);
      onChanged();
      onClose();
    } catch (err) {
      console.error(err);
      setNotice("Couldn't block this user. Try again.");
      setSheet(null);
      setBusy(false);
    }
  };

  const handleRemoveTag = async () => {
    setSheet(null);
    try {
      await removeMyTag(myId, story.id);
      setGroups((gs) =>
        gs.map((g, i) =>
          i !== gi
            ? g
            : {
                ...g,
                stories: g.stories.map((s) =>
                  s.id === story.id ? { ...s, tags: s.tags.filter((t) => t.userId !== myId) } : s
                ),
              }
        )
      );
      setNotice("You've been untagged.");
      onChanged();
    } catch (err) {
      console.error(err);
      setNotice("Couldn't remove your tag. Try again.");
    }
  };

  const handleReport = async (reason, note) => {
    const result = await reportStory(myId, story, reason, note);
    setSheet(null);
    if (result.ok) setNotice("Thanks — we'll review this story.");
    else if (result.alreadyReported) setNotice("You've already reported this story.");
    else setNotice(result.error);
  };

  const videoProgress = () => {
    const v = videoRef.current;
    if (v?.duration) setProgress(v.currentTime / v.duration);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black" role="dialog" aria-label={`${group.name}'s story`}>
      <div className="relative h-full w-full max-w-md overflow-hidden bg-black sm:h-[92vh] sm:rounded-2xl">
        {/* Media */}
        {story.media_type === "image" ? (
          // eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL; nothing for next/image to optimise or cache
          <img
            key={story.id}
            src={story.url}
            alt={story.caption || `${group.name}'s story`}
            onLoad={onShown}
            onError={() => setReady(true)}
            className="absolute inset-0 h-full w-full object-contain"
          />
        ) : (
          <video
            key={story.id}
            ref={videoRef}
            src={story.url}
            playsInline
            muted={muted}
            onLoadedData={onShown}
            onTimeUpdate={videoProgress}
            onEnded={next}
            onError={() => setReady(true)}
            className="absolute inset-0 h-full w-full object-contain"
          />
        )}

        {/* Tap / hold surface */}
        <div
          className="absolute inset-0 select-none"
          style={{ touchAction: "manipulation", WebkitTouchCallout: "none" }}
          onPointerDown={onPointerDown}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerCancel}
          onPointerLeave={onPointerCancel}
          onContextMenu={(e) => e.preventDefault()}
        />

        {/* Header */}
        <div className="pointer-events-none absolute inset-x-0 top-0 bg-gradient-to-b from-black/60 to-transparent px-3 pb-8 pt-[max(0.75rem,env(safe-area-inset-top))]">
          <div className="flex gap-1">
            {group.stories.map((s, i) => (
              <div key={s.id} className="h-[3px] flex-1 overflow-hidden rounded-full bg-white/30">
                <div
                  className="h-full bg-white"
                  style={{ width: `${(i < si ? 1 : i === si ? progress : 0) * 100}%` }}
                />
              </div>
            ))}
          </div>
          <div className="mt-3 flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-surface-raised text-xs font-bold text-foreground">
              {group.initials}
            </span>
            <span className="text-sm font-semibold text-white">{group.isSelf ? "Your story" : group.name}</span>
            <span className="text-xs text-white/70">{timeAgo(story.created_at)}</span>
            <div className="pointer-events-auto ml-auto flex items-center">
              {story.media_type === "video" && (
                <button
                  onClick={() => setMuted((m) => !m)}
                  aria-label={muted ? "Unmute" : "Mute"}
                  className="flex h-11 w-11 items-center justify-center text-white"
                >
                  {muted ? "🔇" : "🔊"}
                </button>
              )}
              <button
                onClick={() => setSheet("menu")}
                aria-label="Story options"
                className="flex h-11 w-11 items-center justify-center text-white"
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                  <circle cx="5" cy="12" r="2" />
                  <circle cx="12" cy="12" r="2" />
                  <circle cx="19" cy="12" r="2" />
                </svg>
              </button>
              <button onClick={onClose} aria-label="Close" className="flex h-11 w-11 items-center justify-center text-white">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M18 6 6 18M6 6l12 12" strokeLinecap="round" />
                </svg>
              </button>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 space-y-2 bg-gradient-to-t from-black/70 to-transparent px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-12">
          {story.location_name && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold text-white backdrop-blur">
              <span aria-hidden>{LOCATION_ICON[story.location_type]}</span>
              {story.location_name}
            </span>
          )}
          {story.caption && <p className="whitespace-pre-wrap text-sm leading-snug text-white">{story.caption}</p>}
          {story.tags.length > 0 && (
            <p className="text-xs text-white/80">
              with <span className="font-semibold text-white">{story.tags.map((t) => (t.userId === myId ? "you" : t.name)).join(", ")}</span>
            </p>
          )}
          {isOwn && viewCount !== null && (
            <p className="text-xs text-white/70">
              👁 {viewCount} {viewCount === 1 ? "view" : "views"}
            </p>
          )}
        </div>

        {notice && (
          <div className="pointer-events-none absolute inset-x-0 top-24 flex justify-center px-4">
            <span className="rounded-full bg-black/80 px-4 py-2 text-xs font-semibold text-white">{notice}</span>
          </div>
        )}

        {/* Options sheet */}
        {sheet === "menu" && (
          <Sheet onClose={() => setSheet(null)}>
            {isOwn ? (
              <SheetButton danger onClick={() => setSheet("delete")}>
                Delete story
              </SheetButton>
            ) : (
              <>
                {amTagged && <SheetButton onClick={handleRemoveTag}>Remove my tag</SheetButton>}
                <SheetButton danger onClick={() => setSheet("report")}>
                  Report story
                </SheetButton>
                <SheetButton danger onClick={() => setSheet("block")}>
                  Block {group.name}
                </SheetButton>
              </>
            )}
            <SheetButton onClick={() => setSheet(null)}>Cancel</SheetButton>
          </Sheet>
        )}

        {sheet === "delete" && (
          <Confirm
            title="Delete this story?"
            body="It'll be removed for everyone right away."
            confirmLabel="Delete"
            busy={busy}
            onConfirm={handleDelete}
            onCancel={() => setSheet(null)}
          />
        )}

        {sheet === "block" && (
          <Confirm
            title={`Block ${group.name}?`}
            body="You won't see each other's stories, and they can't tag you. They won't be told."
            confirmLabel="Block"
            busy={busy}
            onConfirm={handleBlock}
            onCancel={() => setSheet(null)}
          />
        )}
      </div>

      {sheet === "report" && (
        <ReportModal targetLabel={`${group.name}'s story`} onClose={() => setSheet(null)} onSubmit={handleReport} />
      )}
    </div>
  );
}

function Sheet({ children, onClose }) {
  return (
    <div className="absolute inset-0 z-10 flex items-end bg-black/50" onClick={onClose}>
      <div
        className="w-full space-y-1 rounded-t-2xl bg-surface p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </div>
  );
}

function SheetButton({ children, onClick, danger }) {
  return (
    <button
      onClick={onClick}
      className={`min-h-12 w-full rounded-xl px-4 text-sm font-semibold hover:bg-surface-raised ${
        danger ? "text-rival-red" : "text-foreground"
      }`}
    >
      {children}
    </button>
  );
}

function Confirm({ title, body, confirmLabel, busy, onConfirm, onCancel }) {
  return (
    <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/60 px-6">
      <div className="w-full max-w-xs rounded-2xl bg-surface p-5 text-center">
        <h3 className="text-base font-bold text-foreground">{title}</h3>
        <p className="mt-1.5 text-sm text-muted">{body}</p>
        <div className="mt-5 flex gap-2">
          <button
            onClick={onCancel}
            disabled={busy}
            className="min-h-11 flex-1 rounded-full border border-border-subtle text-sm font-semibold text-foreground"
          >
            Cancel
          </button>
          <button
            onClick={onConfirm}
            disabled={busy}
            className="min-h-11 flex-1 rounded-full bg-rival-red text-sm font-bold text-white disabled:opacity-50"
          >
            {busy ? "…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
