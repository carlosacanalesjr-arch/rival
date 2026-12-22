"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useChallenges } from "@/app/lib/ChallengesContext";
import { useAuth } from "@/app/lib/AuthContext";
import { canOpenChallenge } from "@/app/lib/challengeCategories";
import { collapseFormats, orderChallenges } from "@/app/lib/challengeLayout";
import { homeCategories } from "@/app/lib/homeSports";
import { useMySports } from "@/app/lib/mySports";
import { HOME_ROTATE_SECONDS } from "@/app/lib/homeConfig";
import { ChallengeCard } from "@/app/components/ChallengesScreen";

// Home's challenges "for you": one big card at a time, advancing every HOME_ROTATE_SECONDS
// (app/lib/homeConfig.js) with a smooth scroll. Swipe to move by hand; touching, hovering or
// focusing it pauses it, and so does a hidden tab. With "reduce motion" on it never moves by itself.
//
// Which challenges: ones the member hasn't joined that are open or about to start, from the
// categories their sports map to (app/lib/homeSports.js; Admin > Challenges > Templates). Members
// who haven't picked a sport get a prompt and, meanwhile, every category. The Challenges page
// always shows everything.
const MAX_CARDS = 8;

const reduceMotionQuery = "(prefers-reduced-motion: reduce)";
function subscribeReduceMotion(onChange) {
  const mq = window.matchMedia(reduceMotionQuery);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}
const useReducedMotion = () =>
  useSyncExternalStore(
    subscribeReduceMotion,
    () => window.matchMedia(reduceMotionQuery).matches,
    () => false
  );

function subscribeVisibility(onChange) {
  document.addEventListener("visibilitychange", onChange);
  return () => document.removeEventListener("visibilitychange", onChange);
}
const usePageVisible = () =>
  useSyncExternalStore(
    subscribeVisibility,
    () => document.visibilityState === "visible",
    () => true
  );

export default function HomeChallenges() {
  const { challenges } = useChallenges();
  const { user } = useAuth();
  const sports = useMySports(user?.id);
  const [now] = useState(() => Date.now());

  const mySports = [sports.main, ...sports.extras].filter(Boolean);
  const categories = mySports.length ? homeCategories(mySports) : null;
  // One card per movement with formats (challengeFormats.js).
  const items = collapseFormats(orderChallenges(
    challenges.filter(
      (c) =>
        canOpenChallenge(c, user?.isTrainer) &&
        !c.joined &&
        !c.ended &&
        c.joinable &&
        (!categories || categories.has(c.category))
    ),
    now
  )).slice(0, MAX_CARDS);

  const needsSport = Boolean(user) && !user.isBusiness && sports.status === "ready" && !sports.main;

  return (
    <section className="mt-8" aria-labelledby="home-for-you-title" data-testid="home-for-you">
      <div className="flex items-baseline justify-between px-4">
        <h2 id="home-for-you-title" className="text-subheading text-foreground">
          {categories ? `For you · ${sports.main}` : "Challenges"}
        </h2>
        {categories && (
          <Link href="/settings#sports" className="-my-2 flex min-h-11 items-center px-1 text-meta font-semibold text-muted-2 hover:text-foreground">
            Change
          </Link>
        )}
      </div>

      {needsSport && (
        <div className="mx-4 mt-2 rounded-2xl border border-rival-red/40 bg-rival-red/10 p-4" data-testid="pick-sport-prompt">
          <p className="text-sm font-semibold text-foreground">What do you train for?</p>
          <p className="mt-0.5 text-meta text-muted">Pick your sport and Home will show the challenges that fit it.</p>
          <Link
            href="/select-sports"
            className="mt-3 inline-flex min-h-10 items-center rounded-full bg-rival-red px-4 text-xs font-bold text-white hover:bg-red-600"
          >
            Choose your sport
          </Link>
        </div>
      )}

      {items.length > 0 ? (
        <Rotator items={items} />
      ) : (
        <div className="mx-4 mt-2 flex min-h-20 items-center justify-center rounded-2xl border border-dashed border-border-subtle px-6 text-center text-meta text-muted-2">
          {categories ? "No new challenges for your sports right now. Check back soon." : "No new challenges right now. Check back soon."}
        </div>
      )}

      <div className="mt-2 flex justify-center">
        <Link href="/challenges" className="flex min-h-11 items-center px-3 text-meta font-semibold text-rival-red" data-testid="see-all-challenges">
          See all challenges
        </Link>
      </div>
    </section>
  );
}

function Rotator({ items }) {
  const router = useRouter();
  const trackRef = useRef(null);
  const [index, setIndex] = useState(0);
  const [hovered, setHovered] = useState(false);
  const [touched, setTouched] = useState(false);
  const [focused, setFocused] = useState(false);
  const reduceMotion = useReducedMotion();
  const visible = usePageVisible();
  const count = items.length;
  const current = Math.min(index, count - 1);
  const paused = hovered || touched || focused || !visible;

  const goTo = (i, smooth = !reduceMotion) => {
    const track = trackRef.current;
    if (!track) return;
    track.scrollTo({ left: i * track.clientWidth, behavior: smooth ? "smooth" : "auto" });
  };

  // One timer per card shown: a swipe or a dot restarts the count.
  useEffect(() => {
    if (paused || reduceMotion || count < 2) return;
    const timer = setTimeout(() => {
      const track = trackRef.current;
      if (track) track.scrollTo({ left: ((current + 1) % count) * track.clientWidth, behavior: "smooth" });
    }, HOME_ROTATE_SECONDS * 1000);
    return () => clearTimeout(timer);
  }, [current, paused, reduceMotion, count]);

  const onScroll = (e) => {
    const track = e.currentTarget;
    const i = Math.round(track.scrollLeft / Math.max(1, track.clientWidth));
    if (i !== index) setIndex(i);
  };

  return (
    <div
      role="region"
      aria-roledescription="carousel"
      aria-label="Challenges for you"
      data-paused={paused ? "true" : "false"}
      data-index={current}
      onPointerEnter={(e) => e.pointerType === "mouse" && setHovered(true)}
      onPointerLeave={(e) => e.pointerType === "mouse" && setHovered(false)}
      onTouchStart={() => setTouched(true)}
      onTouchEnd={() => setTouched(false)}
      onTouchCancel={() => setTouched(false)}
      onFocus={() => setFocused(true)}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setFocused(false)}
    >
      <div
        ref={trackRef}
        onScroll={onScroll}
        className="mt-2 flex snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        data-testid="home-rotator-track"
      >
        {items.map((c, i) => (
          <div
            key={c.id}
            data-category={c.category}
            className="w-full shrink-0 snap-center px-4"
            role="group"
            aria-roledescription="slide"
            aria-label={`${i + 1} of ${count}`}
            aria-hidden={i !== current}
            inert={i !== current ? true : undefined}
          >
            <ChallengeCard challenge={c} onOpen={(id) => router.push(`/challenges/${id}`)} className="h-full w-full" />
          </div>
        ))}
      </div>
      {count > 1 && (
        <div className="mt-3 flex justify-center gap-1" role="group" aria-label="Choose a challenge">
          {items.map((c, i) => (
            <button
              key={c.id}
              type="button"
              onClick={() => goTo(i)}
              aria-label={`Show ${c.title}`}
              aria-current={i === current ? "true" : undefined}
              className="flex h-6 w-6 items-center justify-center"
            >
              <span className={`block h-1.5 rounded-full transition-all ${i === current ? "w-4 bg-rival-red" : "w-1.5 bg-border-strong"}`} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
