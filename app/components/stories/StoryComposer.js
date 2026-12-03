"use client";

import { useCallback, useEffect, useState } from "react";
import { CAPTION_MAX, createStory, searchPlaces, searchTaggableUsers } from "@/app/lib/stories";

const MAX_TAGS = 10;
const LOCATION_TYPES = [
  { key: "gym", label: "Gym" },
  { key: "park", label: "Park" },
  { key: "city", label: "City" },
];

// Debounced async search: returns { results, loading, error } for `query`.
function useSearch(query, search) {
  const [state, setState] = useState({ results: [], loading: false, error: "" });
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      setState((s) => ({ ...s, loading: true, error: "" }));
      try {
        const results = await search(q);
        if (!cancelled) setState({ results, loading: false, error: "" });
      } catch (err) {
        console.error(err);
        if (!cancelled) setState({ results: [], loading: false, error: err.message || "Search failed" });
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [query, search]);
  return query.trim().length < 2 ? { results: [], loading: false, error: "" } : state;
}

// New-story sheet: preview, caption, tagged people, and an optional gym / park / city.
// previewUrl is an object URL for `file`, owned (and revoked) by the caller.
export default function StoryComposer({ file, previewUrl, mediaType, userId, onClose, onPosted }) {
  const [caption, setCaption] = useState("");
  const [tags, setTags] = useState([]);
  const [tagQuery, setTagQuery] = useState("");
  const [location, setLocation] = useState(null);
  const [locationType, setLocationType] = useState("gym");
  const [placeQuery, setPlaceQuery] = useState("");
  const [posting, setPosting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const original = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = original;
    };
  }, []);

  const people = useSearch(tagQuery, searchTaggableUsers);
  // Stable per type: useSearch re-runs whenever its search function changes.
  const searchPlacesOfType = useCallback((q) => searchPlaces(q, locationType), [locationType]);
  const places = useSearch(placeQuery, searchPlacesOfType);
  const tagResults = people.results.filter((p) => !tags.some((t) => t.userId === p.userId));

  const share = async () => {
    setPosting(true);
    setError("");
    try {
      await createStory({ userId, file, mediaType, caption, location, tags });
      onPosted();
    } catch (err) {
      console.error(err);
      setError(err.message || "Couldn't post your story. Try again.");
      setPosting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center" role="dialog" aria-label="New story">
      <div className="flex max-h-full w-full max-w-md flex-col overflow-hidden rounded-t-2xl border border-border-subtle bg-surface sm:max-h-[92vh] sm:rounded-2xl">
        <div className="flex items-center justify-between border-b border-border-subtle px-4 py-2">
          <button onClick={onClose} disabled={posting} className="min-h-11 text-sm font-semibold text-muted">
            Cancel
          </button>
          <h2 className="text-base font-bold text-foreground">New story</h2>
          <button
            onClick={share}
            disabled={posting}
            className="min-h-11 text-sm font-extrabold text-rival-red disabled:opacity-50"
          >
            {posting ? "Posting…" : "Share"}
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-4">
          <div className="mx-auto aspect-[9/16] max-h-[40vh] overflow-hidden rounded-xl bg-black">
            {mediaType === "image" ? (
                // eslint-disable-next-line @next/next/no-img-element -- local blob preview
                <img src={previewUrl} alt="Story preview" className="h-full w-full object-contain" />
              ) : (
              <video src={previewUrl} className="h-full w-full object-contain" autoPlay muted loop playsInline />
            )}
          </div>

          <div>
            <label htmlFor="story-caption" className="text-xs font-semibold uppercase tracking-wide text-muted-2">
              Caption
            </label>
            <textarea
              id="story-caption"
              value={caption}
              onChange={(e) => setCaption(e.target.value.slice(0, CAPTION_MAX))}
              rows={2}
              placeholder="What's happening?"
              className="mt-1.5 w-full rounded-xl border border-border-subtle bg-background px-3 py-2.5 text-sm text-foreground placeholder:text-muted-3 focus:border-rival-red focus:outline-none"
            />
            <p className="text-right text-[11px] text-muted-3">
              {caption.length}/{CAPTION_MAX}
            </p>
          </div>

          <div>
            <label htmlFor="story-tags" className="text-xs font-semibold uppercase tracking-wide text-muted-2">
              Tag people
            </label>
            {tags.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-2">
                {tags.map((t) => (
                  <Chip key={t.userId} onRemove={() => setTags((ts) => ts.filter((x) => x.userId !== t.userId))}>
                    {t.name}
                  </Chip>
                ))}
              </div>
            )}
            {tags.length < MAX_TAGS ? (
              <>
                <input
                  id="story-tags"
                  value={tagQuery}
                  onChange={(e) => setTagQuery(e.target.value)}
                  placeholder="Search by name"
                  autoComplete="off"
                  className="mt-2 w-full rounded-xl border border-border-subtle bg-background px-3 py-2.5 text-sm text-foreground placeholder:text-muted-3 focus:border-rival-red focus:outline-none"
                />
                <Results
                  loading={people.loading}
                  error={people.error}
                  empty={tagQuery.trim().length >= 2 && !people.loading && !tagResults.length ? "No one found" : ""}
                >
                  {tagResults.map((p) => (
                    <ResultButton
                      key={p.userId}
                      onClick={() => {
                        setTags((ts) => [...ts, p]);
                        setTagQuery("");
                      }}
                      title={p.name}
                      detail={p.username ? `@${p.username}` : ""}
                    />
                  ))}
                </Results>
              </>
            ) : (
              <p className="mt-2 text-xs text-muted-2">You can tag up to {MAX_TAGS} people.</p>
            )}
          </div>

          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-2">Location</p>
            {location ? (
              <div className="mt-2">
                <Chip onRemove={() => setLocation(null)}>{location.name}</Chip>
              </div>
            ) : (
              <>
                <div className="mt-2 grid grid-cols-3 gap-2">
                  {LOCATION_TYPES.map(({ key, label }) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setLocationType(key)}
                      className={`min-h-10 rounded-xl border text-sm font-semibold ${
                        locationType === key
                          ? "border-rival-red bg-rival-red/15 text-rival-red"
                          : "border-border-subtle bg-background text-foreground-secondary"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <input
                  value={placeQuery}
                  onChange={(e) => setPlaceQuery(e.target.value)}
                  placeholder={`Search ${locationType === "gym" ? "gyms" : locationType === "park" ? "parks" : "cities"}`}
                  aria-label="Search locations"
                  autoComplete="off"
                  className="mt-2 w-full rounded-xl border border-border-subtle bg-background px-3 py-2.5 text-sm text-foreground placeholder:text-muted-3 focus:border-rival-red focus:outline-none"
                />
                <Results
                  loading={places.loading}
                  error={places.error}
                  empty={placeQuery.trim().length >= 2 && !places.loading && !places.results.length ? "No places found" : ""}
                >
                  {places.results.map((p) => (
                    <ResultButton
                      key={p.placeId}
                      onClick={() => {
                        setLocation({ name: p.name, type: p.type, placeId: p.placeId });
                        setPlaceQuery("");
                      }}
                      title={p.name}
                      detail={p.detail}
                    />
                  ))}
                </Results>
              </>
            )}
          </div>

          {error && (
            <p role="alert" className="rounded-xl bg-rival-red/10 px-3 py-2 text-sm text-rival-red">
              {error}
            </p>
          )}
          <p className="text-[11px] text-muted-3">Stories disappear after 24 hours.</p>
        </div>
      </div>
    </div>
  );
}

function Chip({ children, onRemove }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-surface-raised py-1 pl-3 pr-1 text-sm text-foreground">
      {children}
      <button onClick={onRemove} aria-label={`Remove ${children}`} className="flex h-7 w-7 items-center justify-center text-muted">
        ×
      </button>
    </span>
  );
}

function Results({ loading, error, empty, children }) {
  if (loading) return <p className="mt-2 text-xs text-muted-2">Searching…</p>;
  if (error) return <p className="mt-2 text-xs text-rival-red">{error}</p>;
  if (empty) return <p className="mt-2 text-xs text-muted-2">{empty}</p>;
  return <div className="mt-1 divide-y divide-border-subtle">{children}</div>;
}

function ResultButton({ title, detail, onClick }) {
  return (
    <button type="button" onClick={onClick} className="flex min-h-11 w-full flex-col items-start justify-center py-2 text-left">
      <span className="text-sm font-semibold text-foreground">{title}</span>
      {detail && <span className="text-xs text-muted-2">{detail}</span>}
    </button>
  );
}
