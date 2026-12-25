"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/app/lib/AuthContext";
import { getInitials } from "@/app/lib/initials";
import { ACCEPTED_MEDIA, fetchStoryGroups, validateMedia } from "@/app/lib/stories";
import StoryViewer from "@/app/components/stories/StoryViewer";
import StoryComposer from "@/app/components/stories/StoryComposer";

function Ring({ active, children }) {
  return (
    <span
      className={`flex h-16 w-16 items-center justify-center rounded-full p-[2px] ${
        active ? "bg-gradient-to-tr from-rival-red-dim via-rival-red to-orange-500" : "bg-surface-raised"
      }`}
    >
      <span className="flex h-full w-full items-center justify-center rounded-full bg-background">
        <span className="relative flex h-[92%] w-[92%] items-center justify-center rounded-full bg-surface-raised text-sm font-bold text-foreground">
          {children}
        </span>
      </span>
    </span>
  );
}

const PlusBadge = () => (
  <span className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full border-2 border-background bg-rival-red text-[11px] leading-none text-white">
    +
  </span>
);

// Top-of-feed avatar row for 24-hour Stories. Gradient ring = has a story you haven't seen.
export default function StoriesRow() {
  const { user, initializing } = useAuth();
  const [groups, setGroups] = useState([]);
  const [viewerStart, setViewerStart] = useState(null);
  const [draft, setDraft] = useState(null); // { file, mediaType, previewUrl }
  const [error, setError] = useState("");
  const fileInput = useRef(null);
  const userId = user?.id;

  const load = useCallback(async () => {
    if (!userId) return;
    try {
      setGroups(await fetchStoryGroups(userId));
    } catch (err) {
      console.error(err);
    }
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    fetchStoryGroups(userId)
      .then((g) => !cancelled && setGroups(g))
      .catch(console.error);
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const pickFile = () => {
    setError("");
    fileInput.current?.click();
  };

  const onFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const ready = await validateMedia(file);
      setDraft({ file: ready.file, mediaType: ready.mediaType, previewUrl: URL.createObjectURL(ready.file) });
    } catch (err) {
      setError(err.message);
    }
  };

  const closeDraft = () => {
    URL.revokeObjectURL(draft.previewUrl);
    setDraft(null);
  };

  // Updates the ring without re-sorting, so the open viewer's group order stays put.
  const onStoryViewed = useCallback((storyId) => {
    setGroups((prev) =>
      prev.map((g) => {
        if (!g.stories.some((s) => s.id === storyId)) return g;
        const stories = g.stories.map((s) => (s.id === storyId ? { ...s, viewed: true } : s));
        return { ...g, stories, hasUnviewed: stories.some((s) => !s.viewed) };
      })
    );
  }, []);

  if (initializing) return <section aria-label="Stories" className="h-[105px] border-b border-border-subtle" />;

  const own = groups.find((g) => g.isSelf);
  const others = groups.filter((g) => !g.isSelf);
  const myInitials = user ? getInitials(user) : "";

  return (
    <>
      <section
        aria-label="Stories"
        className="no-scrollbar flex gap-4 overflow-x-auto border-b border-border-subtle bg-background px-4 py-3"
      >
        {!user ? (
          <Link href="/login" className="flex w-16 shrink-0 flex-col items-center gap-1.5">
            <Ring active={false}>
              ?
              <PlusBadge />
            </Ring>
            <span className="w-full truncate text-center text-[11px] text-muted">Sign in</span>
          </Link>
        ) : (
          <div className="relative flex w-16 shrink-0 flex-col items-center gap-1.5">
            <button
              onClick={own ? () => setViewerStart(groups.indexOf(own)) : pickFile}
              aria-label={own ? "View your story" : "Add to your story"}
              className="flex flex-col items-center gap-1.5"
            >
              <Ring active={Boolean(own)}>
                {myInitials}
                {!own && <PlusBadge />}
              </Ring>
              <span className="w-16 truncate text-center text-[11px] text-muted">Your Story</span>
            </button>
            {own && (
              <button
                onClick={pickFile}
                aria-label="Add to your story"
                className="absolute left-[42px] top-[42px] flex h-6 w-6 items-center justify-center rounded-full border-2 border-background bg-rival-red text-xs leading-none text-white"
              >
                +
              </button>
            )}
          </div>
        )}

        {others.map((g) => (
          <button
            key={g.userId}
            onClick={() => setViewerStart(groups.indexOf(g))}
            className="flex w-16 shrink-0 flex-col items-center gap-1.5"
          >
            <Ring active={g.hasUnviewed}>{g.initials}</Ring>
            <span className="w-full truncate text-center text-[11px] text-muted">{g.name}</span>
          </button>
        ))}

        <input ref={fileInput} type="file" accept={ACCEPTED_MEDIA} onChange={onFile} className="hidden" />
      </section>

      {error && (
        <div role="alert" className="flex items-start justify-between gap-3 border-b border-border-subtle bg-rival-red/10 px-4 py-2 text-xs text-foreground">
          <span>{error}</span>
          <button onClick={() => setError("")} className="font-semibold text-rival-red">
            Dismiss
          </button>
        </div>
      )}

      {viewerStart !== null && (
        <StoryViewer
          groups={groups}
          startGroup={viewerStart}
          myId={userId}
          onClose={() => setViewerStart(null)}
          onStoryViewed={onStoryViewed}
          onChanged={load}
        />
      )}

      {draft && (
        <StoryComposer
          file={draft.file}
          previewUrl={draft.previewUrl}
          mediaType={draft.mediaType}
          userId={userId}
          onClose={closeDraft}
          onPosted={() => {
            closeDraft();
            load();
          }}
        />
      )}
    </>
  );
}
