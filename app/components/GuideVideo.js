"use client";

import { useEffect, useRef, useState } from "react";
import { authFetch } from "@/app/lib/authFetch";
import { youTubeId } from "@/app/lib/guideVideos";

// "Watch the guide": YouTube's standard embedded player for a guide video (app/lib/guideVideos.js).
// Hidden when the video can't be watched here: removed, private or not embeddable (checked with
// /api/guide-video), or when the player itself reports an error.

let apiPromise = null;
function loadYouTubeApi() {
  if (typeof window === "undefined") return Promise.reject(new Error("no window"));
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (!apiPromise) {
    apiPromise = new Promise((resolve, reject) => {
      const previous = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        previous?.();
        resolve(window.YT);
      };
      const script = document.createElement("script");
      script.src = "https://www.youtube.com/iframe_api";
      script.async = true;
      script.onerror = () => {
        apiPromise = null;
        reject(new Error("YouTube API didn't load"));
      };
      document.head.appendChild(script);
    });
  }
  return apiPromise;
}

const checked = new Map(); // video id -> true | false | null, for this visit

export default function GuideVideo({ url, title = "Watch the guide", className = "" }) {
  const id = youTubeId(url);
  const [available, setAvailable] = useState(() => (id && checked.has(id) ? checked.get(id) : undefined));
  const [failed, setFailed] = useState(false);
  const frame = useRef(null);

  useEffect(() => {
    if (!id || checked.has(id)) return;
    let live = true;
    authFetch(`/api/guide-video?v=${id}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { available: null }))
      .catch(() => ({ available: null }))
      .then((body) => {
        const value = body?.available ?? null;
        checked.set(id, value);
        if (live) setAvailable(value);
      });
    return () => {
      live = false;
    };
  }, [id]);

  // Listen for the player's own errors (2, 5, 100, 101, 150: bad id, can't play, removed, not embeddable).
  useEffect(() => {
    if (!id || available === false || available === undefined || !frame.current) return;
    let player = null;
    let live = true;
    loadYouTubeApi()
      .then((YT) => {
        if (!live || !frame.current) return;
        player = new YT.Player(frame.current, {
          events: {
            onError: () => {
              checked.set(id, false);
              if (live) setFailed(true);
            },
          },
        });
      })
      .catch(() => {});
    return () => {
      live = false;
      void player;
    };
  }, [id, available]);

  if (!id || available === false || failed) return null;
  if (available === undefined) return null;
  return (
    <section className={className} data-testid="guide-video">
      <h2 className="text-subheading text-foreground">{title}</h2>
      <div className="mt-2 aspect-video w-full overflow-hidden rounded-2xl border border-border-subtle bg-black">
        <iframe
          ref={frame}
          src={`https://www.youtube.com/embed/${id}?enablejsapi=1&rel=0&playsinline=1`}
          title={title}
          className="h-full w-full"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          referrerPolicy="strict-origin-when-cross-origin"
          allowFullScreen
          loading="lazy"
        />
      </div>
    </section>
  );
}
