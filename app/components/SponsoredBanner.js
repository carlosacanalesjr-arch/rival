"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { fetchActiveAds } from "@/app/lib/shop/shopData";
import { HOUSE_ADS, HOUSE_AD_SECONDS } from "@/app/lib/homeConfig";

const DISMISS_KEY = "rival_ad_dismissed_v1";

function DismissButton({ onClick, className = "" }) {
  return (
    <button onClick={onClick} aria-label="Dismiss ad" className={className}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M18 6 6 18M6 6l12 12" strokeLinecap="round" />
      </svg>
    </button>
  );
}

function SponsoredLabel({ className = "" }) {
  return <span className={`text-[10px] font-bold uppercase tracking-wide ${className}`}>Sponsored</span>;
}

// 1200x400 image banner with optional headline, discount text and "Shop now" link.
function ImageBanner({ ad, onDismiss }) {
  const hasText = ad.headline || ad.discount_text || ad.link_url;
  return (
    <section className="relative mx-4 mt-4 overflow-hidden rounded-2xl border border-border-subtle bg-surface" data-testid="sponsored-slot" data-ad="ad">
      <div className="relative w-full" style={{ aspectRatio: "1200 / 400" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={ad.image_url} alt={ad.headline || ad.business_name} className="absolute inset-0 h-full w-full object-cover" />
        {hasText && <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent" />}
        <SponsoredLabel className="absolute left-2.5 top-2.5 rounded-full bg-black/60 px-2 py-0.5 text-white backdrop-blur" />
        <DismissButton
          onClick={onDismiss}
          className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-white backdrop-blur hover:bg-black"
        />
        {hasText && (
          <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 p-3">
            <div className="min-w-0">
              {ad.discount_text && (
                <span className="mb-1 inline-block rounded-full bg-rival-red px-2 py-0.5 text-[11px] font-extrabold text-white">
                  {ad.discount_text}
                </span>
              )}
              {ad.headline && <p className="line-clamp-2 text-sm font-extrabold leading-tight text-white drop-shadow">{ad.headline}</p>}
              <p className="truncate text-[11px] font-medium text-white/80">{ad.business_name}</p>
            </div>
            {ad.link_url && (
              <a
                href={ad.link_url}
                target="_blank"
                rel="noopener noreferrer sponsored"
                className="shrink-0 rounded-full bg-white px-4 py-2 text-xs font-extrabold text-black transition hover:bg-white/90"
              >
                Shop now
              </a>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

// Text banner: used when an ad has no image.
function TextBanner({ ad, onDismiss, onPause }) {
  const brand = ad.business_name;
  const tagline = [ad.discount_text, ad.headline].filter(Boolean).join(" · ");
  const badge = (brand || "?").slice(0, 2).toUpperCase();
  const button = "shrink-0 rounded-full bg-rival-red px-4 py-2 text-xs font-bold text-white transition hover:bg-red-600";
  return (
    <section
      className="mx-4 mt-4 overflow-hidden rounded-2xl border border-border-subtle bg-surface"
      data-testid="sponsored-slot"
      data-ad={ad.house ? ad.id : "ad"}
      aria-label="Sponsored"
      onPointerEnter={() => onPause?.(true)}
      onPointerLeave={() => onPause?.(false)}
      onFocus={() => onPause?.(true)}
      onBlur={() => onPause?.(false)}
    >
      <div className="flex items-center justify-between px-4 pt-3">
        <SponsoredLabel className="text-muted" />
        <DismissButton onClick={onDismiss} className="text-muted hover:text-foreground-secondary" />
      </div>
      <div className="flex items-center gap-3 px-4 py-4">
        <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-rival-red to-rival-red-dim text-base font-extrabold text-white">
          {badge}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-foreground">{brand}</p>
          {tagline && <p className="line-clamp-2 text-xs text-muted">{tagline}</p>}
        </div>
        {ad.link_url &&
          (ad.house && ad.link_url.startsWith("/") ? (
            <Link href={ad.link_url} className={button}>
              {ad.cta}
            </Link>
          ) : (
            <a
              href={ad.link_url}
              {...(ad.house ? {} : { target: "_blank", rel: "noopener noreferrer sponsored" })}
              className={button}
            >
              {ad.cta || "Shop now"}
            </a>
          ))}
      </div>
    </section>
  );
}

// Home's Sponsored slot. Shows one active ad from /shop/manage (picked at random when there are
// several); with no image it falls back to the text banner. With no active ad it rotates the
// house ads (app/lib/homeConfig.js) in the same format, pausing while hovered or focused.
// Dismissing hides the slot for the rest of the session.
export default function SponsoredBanner() {
  const [ad, setAd] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [houseIndex, setHouseIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    let cancelled = false;
    try {
      if (sessionStorage.getItem(DISMISS_KEY) === "1") {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- reading a browser-only value after mount
        setDismissed(true);
        return;
      }
    } catch {
      // No storage: just show it.
    }
    fetchActiveAds()
      .then((ads) => {
        if (cancelled) return;
        if (ads.length > 0) setAd(ads[Math.floor(Math.random() * ads.length)]);
        setLoaded(true);
      })
      .catch((err) => {
        console.error("Couldn't load ads", err);
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const showingHouse = loaded && !ad && !dismissed;
  useEffect(() => {
    if (!showingHouse || paused || HOUSE_ADS.length < 2) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") setHouseIndex((i) => (i + 1) % HOUSE_ADS.length);
    }, HOUSE_AD_SECONDS * 1000);
    return () => clearInterval(timer);
  }, [showingHouse, paused]);

  const dismiss = () => {
    setDismissed(true);
    try {
      sessionStorage.setItem(DISMISS_KEY, "1");
    } catch {
      // ignore
    }
  };

  if (dismissed || !loaded) return null;
  if (!ad) {
    const house = HOUSE_ADS[houseIndex % HOUSE_ADS.length];
    return <TextBanner key={house.id} ad={{ ...house, house: true }} onDismiss={dismiss} onPause={setPaused} />;
  }
  if (ad.image_url) return <ImageBanner ad={ad} onDismiss={dismiss} />;
  return <TextBanner ad={ad} onDismiss={dismiss} />;
}
