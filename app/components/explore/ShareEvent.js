"use client";

import { useEffect, useState } from "react";
import { authFetch } from "@/app/lib/authFetch";
import { Avatar } from "@/app/components/social/SocialBits";
import { formatEventLocation, formatEventWhen } from "@/app/lib/eventDisplay";
import { canShareEvent, emailHref, eventPreviewPath, shareText } from "@/app/lib/eventShare";

// Sharing an Explore event (app/lib/eventShare.js): the Share button on each event card and on the
// event page, and the sheet it opens:
//   Share via…        the phone's own share sheet (texts, email, Instagram DMs, WhatsApp…)
//   Copy link / Email the desktop fallbacks (on phones too)
//   Send to a friend  people the member follows get a notification
//   Post to my feed   a post in the friends feed, with an optional note
//   Share to Story    a 9:16 image of the event for Instagram / Facebook Stories
// The link is the public preview (/e/<id>), which anyone can open. Each share is counted by method.

function ShareIcon({ size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M12 3v12M7 8l5-5 5 5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" strokeLinecap="round" />
    </svg>
  );
}

const record = (id, body) =>
  authFetch(`/api/events/${id}/share`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
    .then((r) => r.json().then((b) => ({ ok: r.ok, ...b })))
    .catch(() => ({ ok: false, error: "Couldn't reach Kairos. Check your connection." }));

const Option = ({ icon, label, hint, onClick, href, testId }) => {
  const cls = "flex min-h-14 w-full items-center gap-3 rounded-xl px-3 text-left hover:bg-surface-raised";
  const inner = (
    <>
      <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface-raised text-base">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-foreground">{label}</span>
        {hint && <span className="block text-meta text-muted-2">{hint}</span>}
      </span>
    </>
  );
  return href ? (
    <a href={href} onClick={onClick} className={cls} data-testid={testId}>
      {inner}
    </a>
  ) : (
    <button type="button" onClick={onClick} className={cls} data-testid={testId}>
      {inner}
    </button>
  );
};

function FriendPicker({ event, onDone, onBack }) {
  const [state, setState] = useState({ loading: true, people: [], error: null });
  const [picked, setPicked] = useState([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    authFetch(`/api/events/${event.id}/share`, { cache: "no-store" })
      .then((r) => r.json().then((b) => ({ ok: r.ok, ...b })))
      .then((r) => live && setState({ loading: false, people: r.recipients || [], error: r.ok ? null : r.error }))
      .catch(() => live && setState({ loading: false, people: [], error: "Couldn't load the people you follow." }));
    return () => {
      live = false;
    };
  }, [event.id]);
  const toggle = (id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length >= 20 ? p : [...p, id]));
  const send = async () => {
    setBusy(true);
    const r = await record(event.id, { method: "friend", toIds: picked });
    setBusy(false);
    if (r.ok) onDone(r.sent ? `Sent to ${r.sent} ${r.sent === 1 ? "friend" : "friends"}` : "Already sent today");
    else setState((s) => ({ ...s, error: r.error }));
  };
  return (
    <div data-testid="share-friends">
      <div className="flex items-center gap-2 px-1 pb-2">
        <button type="button" onClick={onBack} className="min-h-10 px-2 text-sm text-muted hover:text-foreground" aria-label="Back">
          ←
        </button>
        <h3 className="text-base font-bold text-foreground">Send to a friend</h3>
      </div>
      {state.loading ? (
        <p className="px-3 py-6 text-center text-sm text-muted-2">Loading…</p>
      ) : state.people.length === 0 ? (
        <p className="px-3 py-6 text-center text-sm text-muted-2">{state.error || "Follow people in Friends to send them events."}</p>
      ) : (
        <ul className="max-h-[45vh] overflow-y-auto">
          {state.people.map((p) => (
            <li key={p.id}>
              <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl px-3 hover:bg-surface-raised">
                <Avatar person={p} size={36} />
                <span className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">{p.name}</span>
                <input type="checkbox" checked={picked.includes(p.id)} onChange={() => toggle(p.id)} className="h-5 w-5 accent-rival-red" data-testid="share-friend-option" />
              </label>
            </li>
          ))}
        </ul>
      )}
      {state.error && state.people.length > 0 && <p className="px-3 pt-2 text-center text-xs text-rival-red">{state.error}</p>}
      <button type="button" onClick={send} disabled={!picked.length || busy} className="btn btn-primary mt-3 w-full" data-testid="share-friend-send">
        {busy ? "Sending…" : picked.length ? `Send to ${picked.length}` : "Send"}
      </button>
    </div>
  );
}

function FeedPost({ event, onDone, onBack }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const post = async () => {
    setBusy(true);
    setError(null);
    const r = await record(event.id, { method: "feed", note });
    setBusy(false);
    if (r.ok) onDone(r.privacy === "private" ? "Posted. Your account is private, so only you see it." : "Posted to your feed");
    else setError(r.error);
  };
  return (
    <div data-testid="share-feed">
      <div className="flex items-center gap-2 px-1 pb-2">
        <button type="button" onClick={onBack} className="min-h-10 px-2 text-sm text-muted hover:text-foreground" aria-label="Back">
          ←
        </button>
        <h3 className="text-base font-bold text-foreground">Post to my feed</h3>
      </div>
      <p className="px-3 text-sm font-semibold text-foreground">{event.title}</p>
      <textarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        maxLength={300}
        rows={3}
        placeholder="Add a note (optional), e.g. Who's in?"
        className="mt-2 w-full rounded-xl border border-border-subtle bg-background px-3 py-2.5 text-sm text-foreground placeholder:text-muted-3"
        data-testid="share-feed-note"
      />
      <p className="px-1 text-[11px] text-muted-2">Your followers see it, following your Friends &amp; privacy settings.</p>
      {error && <p className="pt-2 text-center text-xs text-rival-red">{error}</p>}
      <button type="button" onClick={post} disabled={busy} className="btn btn-primary mt-3 w-full" data-testid="share-feed-post">
        {busy ? "Posting…" : "Post"}
      </button>
    </div>
  );
}

export function ShareEventSheet({ event, onClose }) {
  const [step, setStep] = useState("menu");
  const [toast, setToast] = useState(null);
  const url = typeof window !== "undefined" ? `${window.location.origin}${eventPreviewPath(event.id)}` : eventPreviewPath(event.id);
  const when = formatEventWhen(event);
  const location = formatEventLocation(event);
  const canNative = typeof navigator !== "undefined" && typeof navigator.share === "function";

  const done = (message) => {
    setToast(message);
    setStep("menu");
    setTimeout(() => setToast(null), 2600);
  };

  const native = async () => {
    try {
      await navigator.share({ title: event.title, text: shareText({ title: event.title, when }), url });
      record(event.id, { method: "native" });
      onClose();
    } catch {
      // Cancelled: nothing to do.
    }
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      record(event.id, { method: "copy" });
      done("Link copied");
    } catch {
      window.prompt("Copy this link:", url);
    }
  };
  const story = async () => {
    const imageUrl = `${eventPreviewPath(event.id)}/story`;
    record(event.id, { method: "story" });
    // Phones: hand the image to the share sheet (Instagram, Facebook…) when the browser can.
    try {
      if (canNative && typeof navigator.canShare === "function") {
        const blob = await fetch(imageUrl).then((r) => (r.ok ? r.blob() : null));
        const file = blob && new File([blob], "kairos-event-story.png", { type: "image/png" });
        if (file && navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: event.title });
          onClose();
          return;
        }
      }
    } catch {
      // Cancelled or not supported: download it instead.
    }
    const a = document.createElement("a");
    a.href = `${imageUrl}?download=1`;
    a.download = "kairos-event-story.png";
    document.body.appendChild(a);
    a.click();
    a.remove();
    done("Story image saved. Add it to your Story.");
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center" onClick={onClose}>
      <div
        role="dialog"
        aria-label={`Share ${event.title}`}
        className="w-full max-w-md rounded-t-2xl bg-surface p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
        data-testid="share-sheet"
      >
        {step === "friend" ? (
          <FriendPicker event={event} onDone={done} onBack={() => setStep("menu")} />
        ) : step === "feed" ? (
          <FeedPost event={event} onDone={done} onBack={() => setStep("menu")} />
        ) : (
          <>
            <div className="flex items-start justify-between gap-3 px-3 pb-2 pt-1">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-foreground">Share event</h3>
                <p className="truncate text-meta text-muted-2">{event.title}</p>
              </div>
              <button type="button" onClick={onClose} aria-label="Close" className="flex h-10 w-10 items-center justify-center text-muted hover:text-foreground">
                ✕
              </button>
            </div>
            {canNative && <Option icon="📤" label="Share via…" hint="Text, email, Instagram DMs, WhatsApp…" onClick={native} testId="share-native" />}
            <Option icon="🔗" label="Copy link" hint="Anyone with the link can see the event" onClick={copy} testId="share-copy" />
            <Option
              icon="✉️"
              label="Email"
              href={emailHref({ title: event.title, when, location, url })}
              onClick={() => record(event.id, { method: "email" })}
              testId="share-email"
            />
            <Option icon="👋" label="Send to a friend" hint="People you follow get a notification" onClick={() => setStep("friend")} testId="share-friend" />
            <Option icon="📣" label="Post to my feed" hint="With an optional note" onClick={() => setStep("feed")} testId="share-feed-open" />
            <Option icon="📱" label="Share to Story" hint="A 9:16 image for Instagram or Facebook" onClick={story} testId="share-story" />
          </>
        )}
        {toast && (
          <p role="status" className="mt-2 rounded-xl bg-rival-red/10 px-3 py-2 text-center text-sm font-semibold text-foreground" data-testid="share-toast">
            {toast}
          </p>
        )}
      </div>
    </div>
  );
}

// The Share button. `compact`: the icon-only button on event cards.
export default function ShareEventButton({ event, compact = false, className = "" }) {
  const [open, setOpen] = useState(false);
  if (!canShareEvent(event)) return null;
  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
        onKeyDown={(e) => e.stopPropagation()}
        aria-label={`Share ${event.title}`}
        className={
          compact
            ? `flex h-11 w-11 items-center justify-center text-muted-2 hover:text-foreground-secondary ${className}`
            : `flex min-h-11 items-center justify-center gap-2 rounded-full border border-border-subtle px-4 text-sm font-semibold text-foreground hover:bg-surface-raised ${className}`
        }
        data-testid="share-event"
      >
        <ShareIcon />
        {!compact && "Share"}
      </button>
      {open && (
        <div onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
          <ShareEventSheet event={event} onClose={() => setOpen(false)} />
        </div>
      )}
    </>
  );
}
