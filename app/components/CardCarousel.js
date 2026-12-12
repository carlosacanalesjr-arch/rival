"use client";

import { Children, useCallback, useEffect, useRef, useState } from "react";

// Shared by every carousel, so the hint plays once per device, not once per row.
const HINT_KEY = "rival_carousel_hint_seen_v1";

function Chevron({ dir }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden>
      <path d={dir === "left" ? "m15 18-6-6 6-6" : "m9 18 6-6-6-6"} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// A swipeable row of cards with left/right arrows and (unless `dots` is false) a dot indicator.
//   - Swipe (native scroll with snap) still works; the arrows and dots just drive the same scroll.
//   - The left arrow hides on the first card, the right arrow on the last.
//   - On a member's first visit the right arrow nudges a few times so they notice the row moves.
// `padClass` is the row's side padding; cards snap to it.
export default function CardCarousel({ children, label = "Cards", gapClass = "gap-4", padClass = "px-4", dots = true }) {
  const scrollRef = useRef(null);
  const count = Children.count(children);
  const [active, setActive] = useState(0);
  const [overflows, setOverflows] = useState(false);
  const [hint, setHint] = useState(false);

  const measure = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const kids = Array.from(el.children);
    setOverflows(el.scrollWidth > el.clientWidth + 1);
    if (kids.length === 0) return;
    // At the far end, several cards can be in view at once: count that as the last card.
    if (el.scrollLeft + el.clientWidth >= el.scrollWidth - 2) {
      setActive(kids.length - 1);
      return;
    }
    const origin = kids[0].offsetLeft;
    let best = 0;
    let bestDistance = Infinity;
    kids.forEach((kid, i) => {
      const distance = Math.abs(kid.offsetLeft - origin - el.scrollLeft);
      if (distance < bestDistance) {
        best = i;
        bestDistance = distance;
      }
    });
    setActive(best);
  }, []);

  useEffect(() => {
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [measure, count]);

  // First-visit hint. Deferred a tick so it doesn't flash before the row has laid out.
  useEffect(() => {
    let seen = true;
    try {
      seen = localStorage.getItem(HINT_KEY) === "1";
    } catch {
      // No storage: skip the hint rather than show it every visit.
    }
    if (seen) return;
    const start = setTimeout(() => setHint(true), 400);
    const stop = setTimeout(() => {
      setHint(false);
      try {
        localStorage.setItem(HINT_KEY, "1");
      } catch {
        // ignore
      }
    }, 3400);
    return () => {
      clearTimeout(start);
      clearTimeout(stop);
    };
  }, []);

  const goTo = (index) => {
    const el = scrollRef.current;
    const kids = el ? Array.from(el.children) : [];
    const target = kids[Math.max(0, Math.min(kids.length - 1, index))];
    if (!target) return;
    el.scrollTo({ left: target.offsetLeft - kids[0].offsetLeft, behavior: "smooth" });
  };

  const showControls = overflows && count > 1;
  const arrowClass =
    "absolute top-1/2 z-10 flex h-11 w-11 -translate-y-1/2 items-center justify-center";
  const arrowFace =
    "flex h-9 w-9 items-center justify-center rounded-full bg-black/75 text-white shadow-lg ring-1 ring-white/10 backdrop-blur transition hover:bg-black";

  return (
    <div role="region" aria-roledescription="carousel" aria-label={label}>
      <div className="relative">
        <div
          ref={scrollRef}
          onScroll={measure}
          className={`no-scrollbar relative flex snap-x snap-mandatory ${gapClass} overflow-x-auto ${padClass} scroll-px-4 pb-1`}
        >
          {Children.map(children, (child, i) => (
            <div className="flex shrink-0 snap-start" aria-roledescription="slide" aria-label={`${i + 1} of ${count}`}>
              {child}
            </div>
          ))}
        </div>

        {showControls && active > 0 && (
          <button type="button" onClick={() => goTo(active - 1)} aria-label="Previous" className={`${arrowClass} left-1`}>
            <span className={arrowFace}>
              <Chevron dir="left" />
            </span>
          </button>
        )}
        {showControls && active < count - 1 && (
          <button type="button" onClick={() => goTo(active + 1)} aria-label="Next" className={`${arrowClass} right-1`}>
            <span className={`${arrowFace} ${hint ? "animate-nudge-right" : ""}`}>
              <Chevron dir="right" />
            </span>
          </button>
        )}
      </div>

      {showControls && dots && (
        <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5 px-4">
          {Array.from({ length: count }, (_, i) => (
            <button
              key={i}
              type="button"
              onClick={() => goTo(i)}
              aria-label={`Go to ${i + 1} of ${count}`}
              aria-current={i === active ? "true" : undefined}
              className="flex h-4 items-center"
            >
              <span
                className={`block h-1.5 rounded-full transition-all ${i === active ? "w-5 bg-rival-red" : "w-1.5 bg-muted-3"}`}
              />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
