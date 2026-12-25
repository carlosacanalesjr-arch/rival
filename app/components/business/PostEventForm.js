"use client";

import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/app/lib/AuthContext";
import { useEvents } from "@/app/lib/EventsContext";
import { EVENT_TYPES } from "@/app/lib/eventTypes";
import { EVENT_FORMATS } from "@/app/lib/business";
import { uploadEventImage } from "@/app/lib/exploreEvents";
import { searchPlaces } from "@/app/lib/stories";
import ImageCropper from "@/app/components/shop/ImageCropper";
import ContentGuidelinesModal, { acknowledgeGuidelines, hasAcknowledgedGuidelines } from "@/app/components/explore/ContentGuidelinesModal";

const inputClass =
  "min-h-11 w-full rounded-xl border border-border-subtle bg-surface px-3 text-sm text-foreground placeholder:text-muted-3 focus:border-rival-red focus:outline-none";

const EMPTY = {
  title: "",
  type: "",
  startDate: "",
  startTime: "",
  endDate: "",
  endTime: "",
  venue: "",
  cityText: "",
  city: null, // { label, lat, lng } once picked from the suggestions
  price: "",
  priceInfo: "",
  hostName: "",
  description: "",
  linkUrl: "",
  linkLabel: "Register",
  sponsored: false,
};

function Label({ children, htmlFor }) {
  return (
    <label htmlFor={htmlFor} className="text-xs font-medium text-muted">
      {children}
    </label>
  );
}

// "2026-01-10" + "07:30" in this device's time zone -> ISO string, or null.
function toIso(date, time) {
  if (!date) return null;
  const d = new Date(`${date}T${time || "00:00"}`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

// An ISO time -> { date: "2026-01-10", time: "07:30" } on this device's clock.
function splitIso(iso) {
  if (!iso) return { date: "", time: "" };
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, "0");
  return { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: `${pad(d.getHours())}:${pad(d.getMinutes())}` };
}

// A partner's saved event -> the form's fields (for editing).
function fromEvent(e) {
  const start = splitIso(e.startsAt);
  const end = splitIso(e.endsAt);
  return {
    ...EMPTY,
    title: e.title || "",
    type: e.format || "",
    startDate: start.date,
    startTime: start.time,
    endDate: end.date,
    endTime: end.time,
    venue: e.venue || "",
    cityText: e.city || "",
    city: e.city ? { label: e.city, lat: e.lat ?? null, lng: e.lng ?? null } : null,
    priceInfo: e.priceInfo || "",
    description: e.description || "",
    linkUrl: e.linkUrl || "",
    linkLabel: e.linkLabel || "Register",
  };
}

const addHours = (iso, hours) => (iso ? new Date(Date.parse(iso) + hours * 60 * 60 * 1000).toISOString() : null);
const hasPassed = (iso) => Date.parse(iso) <= Date.now();

// The admin posts Explore events here (live right away; the admin can also mark one as Sponsored).
// `onPosted(event)` runs after a successful post.
//
// Host mode (`host`, a Kairos partner with Event Host): competition / race / fitness event, price
// in words, no host name (it's the business), and the event goes to the admin's approval queue.
// `host.onSubmit(fields)` sends it and returns { ok, error }; `host.initial` is an event to edit.
export default function PostEventForm({ onPosted, host = null }) {
  const { user } = useAuth();
  const { addEvent } = useEvents();
  const isHost = Boolean(host);
  const isAdmin = Boolean(user?.isTrainer) && !isHost;
  const [form, setForm] = useState(() =>
    host?.initial ? fromEvent(host.initial) : { ...EMPTY, hostName: isHost ? host.businessName : isAdmin ? "Kairos" : user?.businessName || "" }
  );
  const [image, setImage] = useState(null); // { blob, preview }
  const [cropperKey, setCropperKey] = useState(0);
  const [suggestions, setSuggestions] = useState([]);
  const [showGuidelines, setShowGuidelines] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [posted, setPosted] = useState(false);
  const latestCity = useRef("");

  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const update = (key) => (e) => set({ [key]: e.target.value });

  const cityQuery = form.city ? "" : form.cityText.trim();
  useEffect(() => {
    latestCity.current = cityQuery;
    if (cityQuery.length < 2) return;
    const timer = setTimeout(() => {
      searchPlaces(cityQuery, "city")
        .then((places) => {
          if (latestCity.current === cityQuery) setSuggestions(places.slice(0, 5));
        })
        .catch(() => {});
    }, 300);
    return () => clearTimeout(timer);
  }, [cityQuery]);

  const startsAt = toIso(form.startDate, form.startTime);
  // No end given: all day (to 11:59 PM), or 2 hours after a start time.
  const fixedEnd =
    form.endDate || form.endTime
      ? toIso(form.endDate || form.startDate, form.endTime || "23:59")
      : form.startTime
        ? addHours(startsAt, 2)
        : toIso(form.startDate, "23:59");
  const price = form.price.trim() === "" ? 0 : Number(form.price);
  const link = form.linkUrl.trim();

  const problems = [];
  if (!form.title.trim()) problems.push("a name");
  if (!form.type) problems.push("a type");
  if (!startsAt) problems.push("a start date");
  if (startsAt && fixedEnd && Date.parse(fixedEnd) < Date.parse(startsAt)) problems.push("an end after the start");
  if (fixedEnd && hasPassed(fixedEnd)) problems.push("a date that hasn't passed");
  if (!form.venue.trim() && !form.cityText.trim()) problems.push("a location");
  if (!Number.isFinite(price) || price < 0) problems.push("a valid price");
  if (!isHost && !form.hostName.trim()) problems.push("a host name");
  if (!/^https:\/\/[^\s]+\.[^\s]+/.test(link)) problems.push("a link starting with https://");
  const isValid = problems.length === 0;

  const submitAsHost = async () => {
    let imageUrl = host.initial?.imageUrl || null;
    if (image?.blob) {
      try {
        imageUrl = await uploadEventImage(user.id, image.blob);
      } catch (err) {
        return { ok: false, error: err.message || "Couldn't upload the image. Try again." };
      }
    }
    return host.onSubmit({
      title: form.title.trim(),
      format: form.type,
      description: form.description.trim(),
      startsAt,
      endsAt: fixedEnd,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      venue: form.venue.trim(),
      city: form.city?.label || form.cityText.trim(),
      lat: form.city?.lat ?? null,
      lng: form.city?.lng ?? null,
      priceInfo: form.priceInfo.trim(),
      linkUrl: link,
      linkLabel: form.linkLabel,
      imageUrl,
    });
  };

  const doSubmit = async () => {
    setSaving(true);
    setError(null);
    if (isHost) {
      const r = await submitAsHost();
      setSaving(false);
      if (!r.ok) return setError(r.error);
      onPosted?.(r.event);
      return;
    }
    const result = await addEvent(
      {
        title: form.title.trim(),
        type: form.type,
        description: form.description.trim(),
        startsAt,
        endsAt: fixedEnd,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        venue: form.venue.trim(),
        city: form.city?.label || form.cityText.trim(),
        lat: form.city?.lat ?? null,
        lng: form.city?.lng ?? null,
        priceCents: Math.round(price * 100),
        hostName: form.hostName.trim(),
        linkUrl: link,
        linkLabel: form.linkLabel,
        sponsored: isAdmin && form.sponsored,
      },
      image?.blob || null
    );
    setSaving(false);
    if (!result.ok) return setError(result.error);
    setForm({ ...EMPTY, hostName: form.hostName });
    setImage(null);
    setCropperKey((k) => k + 1);
    setPosted(true);
    setTimeout(() => setPosted(false), 3000);
    onPosted?.(result.event);
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!isValid || saving) return;
    if (!hasAcknowledgedGuidelines(user.email)) {
      setShowGuidelines(true);
      return;
    }
    doSubmit();
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div>
        <Label htmlFor="ev-title">Event name</Label>
        <input id="ev-title" value={form.title} onChange={update("title")} maxLength={120} className={`${inputClass} mt-1`} />
      </div>

      <div>
        <p className="text-xs font-medium text-muted">Type</p>
        <div className="mt-1.5 grid gap-2">
          {(isHost ? EVENT_FORMATS : EVENT_TYPES).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => set({ type: t.id })}
              aria-pressed={form.type === t.id}
              className={`flex min-h-11 flex-col items-start justify-center rounded-xl border px-3 py-2 text-left transition ${
                form.type === t.id ? "border-rival-red bg-rival-red/10" : "border-border-subtle bg-surface hover:border-border-strong"
              }`}
            >
              <span className={`text-sm font-bold ${form.type === t.id ? "text-rival-red" : "text-foreground"}`}>{t.label}</span>
              <span className="text-[11px] text-muted-2">{t.hint}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div>
          <Label htmlFor="ev-start-date">Start date</Label>
          <input id="ev-start-date" type="date" value={form.startDate} onChange={update("startDate")} className={`${inputClass} mt-1`} />
        </div>
        <div>
          <Label htmlFor="ev-start-time">Start time (optional)</Label>
          <input id="ev-start-time" type="time" value={form.startTime} onChange={update("startTime")} className={`${inputClass} mt-1`} />
        </div>
        <div>
          <Label htmlFor="ev-end-date">End date (optional)</Label>
          <input id="ev-end-date" type="date" value={form.endDate} onChange={update("endDate")} className={`${inputClass} mt-1`} />
        </div>
        <div>
          <Label htmlFor="ev-end-time">End time (optional)</Label>
          <input id="ev-end-time" type="time" value={form.endTime} onChange={update("endTime")} className={`${inputClass} mt-1`} />
        </div>
      </div>
      <p className="-mt-2 text-[11px] text-muted-2">
        No end? It runs all day, or 2 hours if you give a start time. It disappears from Explore once it ends.
      </p>

      <div>
        <Label htmlFor="ev-venue">Venue or address</Label>
        <input id="ev-venue" value={form.venue} onChange={update("venue")} maxLength={200} className={`${inputClass} mt-1`} />
      </div>
      <div className="relative">
        <Label htmlFor="ev-city">City</Label>
        <input
          id="ev-city"
          value={form.cityText}
          onChange={(e) => {
            set({ cityText: e.target.value, city: null });
            if (e.target.value.trim().length < 2) setSuggestions([]);
          }}
          placeholder="Start typing, then pick it from the list"
          className={`${inputClass} mt-1`}
        />
        {cityQuery.length >= 2 && suggestions.length > 0 && (
          <ul className="absolute inset-x-0 z-20 mt-1 overflow-hidden rounded-xl border border-border-subtle bg-surface-raised shadow-lg">
            {suggestions.map((p) => (
              <li key={p.placeId}>
                <button
                  type="button"
                  onClick={() => {
                    const label = [p.name, p.detail].filter(Boolean).join(", ");
                    setSuggestions([]);
                    set({ cityText: label, city: { label, lat: p.lat ?? null, lng: p.lng ?? null } });
                  }}
                  className="flex min-h-11 w-full flex-col justify-center px-3 py-1.5 text-left hover:bg-black/20"
                >
                  <span className="text-sm font-semibold text-foreground">{p.name}</span>
                  {p.detail && <span className="text-[11px] text-muted-2">{p.detail}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-1 text-[11px] text-muted-2">Picking the city from the list lets members find it with the distance filter.</p>
      </div>

      {isHost ? (
        <div>
          <Label htmlFor="ev-price-info">Price info</Label>
          <input
            id="ev-price-info"
            value={form.priceInfo}
            onChange={update("priceInfo")}
            maxLength={120}
            placeholder="e.g. $45 early bird, $60 after Mar 1. Blank = see link"
            className={`${inputClass} mt-1`}
          />
          <p className="mt-1 text-[11px] text-muted-2">Registration and payment happen on your link. Kairos doesn&apos;t take payments.</p>
        </div>
      ) : (
      <div className="grid grid-cols-2 gap-2">
        <div>
          <Label htmlFor="ev-price">Price ($)</Label>
          <input id="ev-price" inputMode="decimal" value={form.price} onChange={update("price")} placeholder="Blank = Free" className={`${inputClass} mt-1`} />
        </div>
        <div>
          <Label htmlFor="ev-host">Host name</Label>
          <input id="ev-host" value={form.hostName} onChange={update("hostName")} maxLength={120} className={`${inputClass} mt-1`} />
        </div>
      </div>
      )}

      <div>
        <Label htmlFor="ev-desc">Description</Label>
        <textarea id="ev-desc" value={form.description} onChange={update("description")} rows={3} maxLength={4000} className={`${inputClass} mt-1 py-2.5`} />
      </div>

      <div>
        <Label htmlFor="ev-link">Link to register or learn more</Label>
        <input id="ev-link" type="url" value={form.linkUrl} onChange={update("linkUrl")} placeholder="https://…" className={`${inputClass} mt-1`} />
        <div className="mt-2 flex gap-2">
          {["Register", "Learn more"].map((label) => (
            <button
              key={label}
              type="button"
              onClick={() => set({ linkLabel: label })}
              aria-pressed={form.linkLabel === label}
              className={`min-h-11 flex-1 rounded-full border text-xs font-bold ${
                form.linkLabel === label ? "border-rival-red bg-rival-red/15 text-rival-red" : "border-border-subtle text-muted"
              }`}
            >
              Button: {label}
            </button>
          ))}
        </div>
      </div>

      <div key={cropperKey}>
        {isHost && host.initial?.imageUrl && !image && (
          <div className="relative mb-3 overflow-hidden rounded-xl bg-surface-raised" style={{ aspectRatio: "1200 / 630" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={host.initial.imageUrl} alt="Current event image" className="absolute inset-0 h-full w-full object-cover" />
          </div>
        )}
        <ImageCropper
          label={isHost && host.initial?.imageUrl ? "Replace the image (optional)" : "Event image (optional)"}
          outputWidth={1200}
          outputHeight={630}
          shape="rounded"
          adjust={image?.original ? { source: image.original, crop: image.crop } : null}
          onCropped={(blob, preview, extra) => setImage((prev) => ({ blob, preview, ...extra, original: extra.original || prev?.original }))}
        />
        {image && (
          <div className="relative mt-3 overflow-hidden rounded-xl bg-surface-raised" style={{ aspectRatio: "1200 / 630" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={image.preview} alt="Event image preview" className="absolute inset-0 h-full w-full object-cover" />
          </div>
        )}
      </div>

      {isAdmin && (
        <label className="flex min-h-11 items-center gap-3 rounded-xl border border-border-subtle bg-surface px-3">
          <input type="checkbox" checked={form.sponsored} onChange={(e) => set({ sponsored: e.target.checked })} className="h-4 w-4 accent-rival-red" />
          <span className="text-sm text-foreground">
            Sponsored <span className="text-muted-2">(paid promotion)</span>
          </span>
        </label>
      )}

      {isHost && (
        <p className="text-[11px] text-muted-2">
          Kairos reviews every event before it shows on Explore, labeled &ldquo;Hosted by {host.businessName}&rdquo;. Changes are reviewed again.
        </p>
      )}
      {!isValid && (form.title || form.type || form.startDate) && (
        <p className="text-xs text-muted-2">Still needed: {problems.join(", ")}.</p>
      )}
      {error && <p className="text-xs text-rival-red">{error}</p>}

      <button
        type="submit"
        disabled={!isValid || saving}
        className="min-h-11 w-full rounded-full bg-rival-red text-sm font-extrabold tracking-wide text-white disabled:opacity-40"
      >
        {saving ? (isHost ? "SENDING…" : "POSTING…") : isHost ? "SEND FOR APPROVAL" : "POST EVENT"}
      </button>

      {posted && <p className="text-center text-xs font-semibold text-emerald-400">Event posted ✓</p>}

      {showGuidelines && (
        <ContentGuidelinesModal
          onCancel={() => setShowGuidelines(false)}
          onAgree={() => {
            acknowledgeGuidelines(user.email);
            setShowGuidelines(false);
            doSubmit();
          }}
        />
      )}
    </form>
  );
}
