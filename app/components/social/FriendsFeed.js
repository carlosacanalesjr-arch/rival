"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/app/lib/AuthContext";
import { socialGet, socialPost } from "@/app/lib/socialClient";
import { submitReport } from "@/app/lib/ReportsContext";
import { ACTIVITY_LABELS, timeAgo } from "@/app/lib/social";
import ReportModal from "@/app/components/explore/ReportModal";
import { Avatar, Confirm, FollowButton, PersonRow, Sheet, SheetButton } from "@/app/components/social/SocialBits";
import { VideoLightbox } from "@/app/components/strength/CompetitiveSubmitModal";
import { disputeLiftVideo, fetchLiftVideo } from "@/app/lib/liftClient";
import { DISPUTE_STAKE_POINTS, MAX_REASON_LENGTH } from "@/app/lib/challengeDisputes";

// Home's Friends feed (app/lib/server/socialStore.js): what the people a member follows have
// done (program workouts, runs and sessions, challenge finishes and placements, badges, personal
// bests), each with a 🔥 and comments, and Report / Block on every post, comment and person.
// Who sees what is decided on the server (privacy and the share toggles in Settings).
export default function FriendsFeed() {
  const { user } = useAuth();
  const [state, setState] = useState({ status: "loading" });
  const [now] = useState(() => Date.now());
  const [finding, setFinding] = useState(false);
  const [notice, setNotice] = useState(null);

  const load = useCallback(async () => {
    const data = await socialGet();
    if (!data.ok) return setState({ status: "error", error: data.error || "Couldn't load your feed." });
    if (data.available === false) return setState({ status: "unavailable", setup: data.setup });
    setState({ status: "ready", feed: data.feed || [], connections: data.connections, suggestions: data.suggestions || [] });
  }, []);

  useEffect(() => {
    if (!user) return;
    let live = true;
    socialGet().then((data) => {
      if (!live) return;
      if (!data.ok) return setState({ status: "error", error: data.error || "Couldn't load your feed." });
      if (data.available === false) return setState({ status: "unavailable", setup: data.setup });
      setState({ status: "ready", feed: data.feed || [], connections: data.connections, suggestions: data.suggestions || [] });
    });
    return () => {
      live = false;
    };
  }, [user]);

  if (!user) return null;

  const flash = (text) => {
    setNotice(text);
    setTimeout(() => setNotice(null), 3000);
  };

  const updateItem = (id, fn) => setState((s) => (s.status === "ready" ? { ...s, feed: s.feed.map((a) => (a.id === id ? fn(a) : a)) } : s));
  const dropItem = (id) => setState((s) => (s.status === "ready" ? { ...s, feed: s.feed.filter((a) => a.id !== id) } : s));

  const friendItems = state.status === "ready" ? state.feed : [];
  const followsSomeone = state.status === "ready" && (state.connections?.following || 0) + (state.connections?.requested || 0) > 0;
  const onlyMine = friendItems.every((a) => a.mine);

  return (
    <section className="mt-8" data-testid="friends-feed" aria-labelledby="friends-feed-title">
      <div className="flex items-baseline justify-between px-4">
        <h2 id="friends-feed-title" className="text-subheading text-foreground">
          Friends
        </h2>
        {state.status === "ready" && (
          <button type="button" onClick={() => setFinding(true)} className="-my-2 min-h-11 px-1 text-meta font-semibold text-rival-red">
            Find people
          </button>
        )}
      </div>

      {state.status === "loading" && <div className="mx-4 mt-2 h-24 animate-pulse rounded-2xl bg-surface" aria-label="Loading your feed" />}

      {state.status === "error" && (
        <div className="mx-4 mt-2 rounded-2xl border border-border-subtle bg-surface p-4 text-center text-meta text-muted-2">
          {state.error}{" "}
          <button type="button" onClick={load} className="font-semibold text-rival-red">
            Try again
          </button>
        </div>
      )}

      {state.status === "unavailable" && (
        <div className="mx-4 mt-2 rounded-2xl border border-dashed border-border-subtle p-5 text-center">
          <p className="text-sm font-semibold text-foreground">Friends are on the way</p>
          <p className="mt-1 text-meta text-muted-2">Soon you&apos;ll be able to follow friends and cheer on their training here.</p>
          {state.setup && <p className="mt-3 rounded-lg bg-surface-raised p-2 text-left text-[11px] text-muted">Admin: {state.setup}</p>}
        </div>
      )}

      {state.status === "ready" && (
        <div className="mt-2 space-y-3 px-4">
          {state.connections?.requests?.length > 0 && <Requests requests={state.connections.requests} onDone={load} />}

          {(!followsSomeone || onlyMine) && (
            <div className="rounded-2xl border border-border-subtle bg-surface p-4" data-testid="friends-empty">
              <p className="text-sm font-semibold text-foreground">Follow friends to see their progress</p>
              <p className="mt-0.5 text-meta text-muted-2">Their workouts, runs, finishes and personal bests show up here.</p>
              {state.suggestions.length > 0 ? (
                <ul className="mt-2 divide-y divide-border-subtle" aria-label="People you may know">
                  {state.suggestions.map((p) => (
                    <PersonRow key={p.id} person={p}>
                      <FollowButton person={p} />
                    </PersonRow>
                  ))}
                </ul>
              ) : (
                <p className="mt-3 text-meta text-muted-2">
                  Add your gym and sports in{" "}
                  <Link href="/settings" className="font-semibold text-rival-red">
                    Settings
                  </Link>{" "}
                  to see people near you.
                </p>
              )}
              <button
                type="button"
                onClick={() => setFinding(true)}
                className="mt-3 min-h-11 w-full rounded-full border border-border-subtle text-sm font-semibold text-foreground"
              >
                Search by name
              </button>
            </div>
          )}

          {friendItems.map((a) => (
            <ActivityCard key={a.id} activity={a} now={now} onUpdate={updateItem} onDrop={dropItem} onReload={load} flash={flash} />
          ))}
        </div>
      )}

      {finding && <FindPeople onClose={() => (setFinding(false), load())} />}

      {notice && (
        <div role="status" className="fixed inset-x-0 bottom-24 z-50 flex justify-center px-4">
          <span className="rounded-full bg-foreground px-4 py-2 text-xs font-semibold text-background">{notice}</span>
        </div>
      )}
    </section>
  );
}

function Requests({ requests, onDone }) {
  const [busy, setBusy] = useState(null);
  const answer = async (person, accept) => {
    setBusy(person.id);
    await socialPost(accept ? "accept" : "decline", { userId: person.id });
    setBusy(null);
    onDone();
  };
  return (
    <div className="rounded-2xl border border-border-subtle bg-surface p-4" data-testid="follow-requests">
      <p className="text-sm font-semibold text-foreground">Follow requests ({requests.length})</p>
      <ul className="mt-1 divide-y divide-border-subtle">
        {requests.map((p) => (
          <PersonRow key={p.id} person={p}>
            <div className="flex shrink-0 gap-1.5">
              <button
                type="button"
                disabled={busy === p.id}
                onClick={() => answer(p, true)}
                className="min-h-9 rounded-full bg-rival-red px-3 text-xs font-bold text-white disabled:opacity-50"
              >
                Accept
              </button>
              <button
                type="button"
                disabled={busy === p.id}
                onClick={() => answer(p, false)}
                className="min-h-9 rounded-full border border-border-subtle px-3 text-xs font-bold text-foreground-secondary disabled:opacity-50"
              >
                Decline
              </button>
            </div>
          </PersonRow>
        ))}
      </ul>
    </div>
  );
}

// One post: who, what, when, 🔥, comments, and the "…" menu.
function ActivityCard({ activity: a, now, onUpdate, onDrop, onReload, flash }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  // { target: "activity" | "comment", comment?, step: "menu" | "report" | "block" | "delete" }
  const [sheet, setSheet] = useState(null);
  const [busy, setBusy] = useState(false);
  const label = a.kind === "event" ? { icon: "📣" } : ACTIVITY_LABELS[a.kind];

  const fire = async () => {
    onUpdate(a.id, (x) => ({ ...x, fired: !x.fired, fires: x.fires + (x.fired ? -1 : 1) }));
    const result = await socialPost("fire", { activityId: a.id });
    if (!result.ok) {
      onUpdate(a.id, (x) => ({ ...x, fired: !x.fired, fires: x.fires + (x.fired ? -1 : 1) }));
      flash(result.error || "Couldn't react. Try again.");
    }
  };

  const send = async (e) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    setSending(true);
    const result = await socialPost("comment", { activityId: a.id, body: text });
    setSending(false);
    if (!result.ok) return flash(result.error || "Couldn't post your comment.");
    setDraft("");
    onReload();
  };

  const person = sheet?.target === "comment" ? sheet.comment.author : a.author;
  const ownTarget = sheet?.target === "comment" ? sheet.comment.mine : a.mine;
  const canDelete = sheet?.target === "comment" ? sheet.comment.mine || a.mine : a.mine;

  const report = async (reason, note) => {
    const isComment = sheet.target === "comment";
    await submitReport({
      kind: isComment ? "comment" : "activity",
      itemId: isComment ? sheet.comment.id : a.id,
      itemLabel: isComment
        ? `Comment by ${sheet.comment.author.name}: "${sheet.comment.body}"`
        : `${a.author.name}: ${a.title}${a.detail ? ` · ${a.detail}` : ""}`,
      reason,
      details: note || null,
    });
    setSheet(null);
    if (isComment) onUpdate(a.id, (x) => ({ ...x, comments: x.comments.filter((c) => c.id !== sheet.comment.id) }));
    else onDrop(a.id);
    flash("Thanks. We'll review it.");
  };

  const blockPerson = async () => {
    setBusy(true);
    const result = await socialPost("block", { userId: person.id });
    setBusy(false);
    setSheet(null);
    if (!result.ok) return flash(result.error || "Couldn't block. Try again.");
    flash(`${person.name} is blocked.`);
    onReload();
  };

  const remove = async () => {
    setBusy(true);
    const result =
      sheet.target === "comment"
        ? await socialPost("delete_comment", { commentId: sheet.comment.id })
        : await socialPost("delete_activity", { activityId: a.id });
    setBusy(false);
    setSheet(null);
    if (!result.ok) return flash(result.error || "Couldn't delete. Try again.");
    if (sheet.target === "comment") onUpdate(a.id, (x) => ({ ...x, comments: x.comments.filter((c) => c.id !== sheet.comment.id) }));
    else onDrop(a.id);
  };

  return (
    <article className="rounded-2xl border border-border-subtle bg-surface p-4" data-testid="activity" aria-label={`${a.author.name}: ${a.title}`}>
      <div className="flex items-start gap-3">
        <Avatar person={a.author} />
        <div className="min-w-0 flex-1">
          <p className="text-sm text-foreground">
            <span className="font-bold">{a.mine ? "You" : a.author.name}</span> <span className="text-muted-2">· {timeAgo(a.createdAt, now)}</span>
          </p>
          <p className="mt-0.5 text-sm font-semibold text-foreground">
            <span aria-hidden="true">{label?.icon} </span>
            {a.title}
          </p>
          {a.detail && (
            <p className={a.event ? "mt-1 whitespace-pre-line text-sm text-foreground-secondary" : "truncate text-meta text-muted-2"}>{a.event ? `“${a.detail}”` : a.detail}</p>
          )}
          {a.event && (
            <Link
              href={`/explore/events/${a.event.id}`}
              className="mt-2 inline-flex min-h-9 items-center rounded-full border border-border-subtle px-3 text-xs font-bold text-foreground"
              data-testid="feed-event-link"
            >
              View event
            </Link>
          )}
        </div>
        <button
          type="button"
          aria-label="More options"
          onClick={() => setSheet({ target: "activity", step: "menu" })}
          className="-mr-2 -mt-2 flex h-11 w-11 shrink-0 items-center justify-center text-muted hover:text-foreground"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <circle cx="5" cy="12" r="1.8" />
            <circle cx="12" cy="12" r="1.8" />
            <circle cx="19" cy="12" r="1.8" />
          </svg>
        </button>
      </div>

      <div className="mt-3 flex items-center gap-2">
        <button
          type="button"
          onClick={fire}
          aria-pressed={a.fired}
          aria-label={a.fired ? "Remove your 🔥" : "Give a 🔥"}
          className={`flex min-h-9 items-center gap-1.5 rounded-full px-3 text-xs font-bold ${
            a.fired ? "bg-rival-red/15 text-rival-red" : "border border-border-subtle text-foreground-secondary"
          }`}
        >
          <span aria-hidden="true">🔥</span>
          {a.fires > 0 && <span>{a.fires}</span>}
        </button>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="min-h-9 rounded-full border border-border-subtle px-3 text-xs font-bold text-foreground-secondary"
        >
          {a.comments.length > 0 ? `Comments (${a.comments.length})` : "Comment"}
        </button>
        {a.liftPr && <LiftPrVideo pr={a.liftPr} mine={a.mine} name={a.author.name} flash={flash} />}
      </div>

      {open && (
        <div className="mt-3 border-t border-border-subtle pt-3">
          {a.comments.length > 0 && (
            <ul className="space-y-2">
              {a.comments.map((c) => (
                <li key={c.id} className="flex items-start gap-2">
                  <Avatar person={c.author} size={28} />
                  <div className="min-w-0 flex-1 rounded-xl bg-surface-raised px-3 py-2">
                    <p className="text-xs font-bold text-foreground">
                      {c.mine ? "You" : c.author.name} <span className="font-normal text-muted-2">· {timeAgo(c.createdAt, now)}</span>
                    </p>
                    <p className="whitespace-pre-wrap break-words text-sm text-foreground">{c.body}</p>
                  </div>
                  <button
                    type="button"
                    aria-label="Comment options"
                    onClick={() => setSheet({ target: "comment", comment: c, step: "menu" })}
                    className="flex h-9 w-9 shrink-0 items-center justify-center text-muted hover:text-foreground"
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                      <circle cx="5" cy="12" r="2" />
                      <circle cx="12" cy="12" r="2" />
                      <circle cx="19" cy="12" r="2" />
                    </svg>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <form onSubmit={send} className="mt-2 flex gap-2">
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              maxLength={500}
              placeholder="Add a comment"
              aria-label="Add a comment"
              className="min-h-11 min-w-0 flex-1 rounded-full border border-border-subtle bg-background px-4 text-sm text-foreground placeholder:text-muted-2"
            />
            <button
              type="submit"
              disabled={sending || !draft.trim()}
              className="min-h-11 rounded-full bg-rival-red px-4 text-sm font-bold text-white disabled:opacity-50"
            >
              Post
            </button>
          </form>
        </div>
      )}

      {sheet?.step === "menu" && (
        <Sheet onClose={() => setSheet(null)} label="Options">
          {canDelete && (
            <SheetButton danger onClick={() => setSheet({ ...sheet, step: "delete" })}>
              Delete {sheet.target === "comment" ? "comment" : "post"}
            </SheetButton>
          )}
          {!ownTarget && (
            <>
              <SheetButton danger onClick={() => setSheet({ ...sheet, step: "report" })}>
                Report {sheet.target === "comment" ? "comment" : "post"}
              </SheetButton>
              <SheetButton danger onClick={() => setSheet({ ...sheet, step: "block" })}>
                Block {person.name}
              </SheetButton>
            </>
          )}
          <SheetButton onClick={() => setSheet(null)}>Cancel</SheetButton>
        </Sheet>
      )}
      {sheet?.step === "report" && (
        <ReportModal
          targetLabel={sheet.target === "comment" ? `${person.name}'s comment` : `${person.name}'s post`}
          onClose={() => setSheet(null)}
          onSubmit={report}
        />
      )}
      {sheet?.step === "block" && (
        <Confirm
          title={`Block ${person.name}?`}
          body="You won't see each other's activity or comments, and any follow between you ends. They won't be told."
          confirmLabel="Block"
          busy={busy}
          onConfirm={blockPerson}
          onCancel={() => setSheet(null)}
        />
      )}
      {sheet?.step === "delete" && (
        <Confirm
          title={sheet.target === "comment" ? "Delete this comment?" : "Delete this post?"}
          body="It'll be removed for everyone right away."
          confirmLabel="Delete"
          busy={busy}
          onConfirm={remove}
          onCancel={() => setSheet(null)}
        />
      )}
    </article>
  );
}

// An Olympic Weightlifting PR with a video (app/lib/liftLog.js): watch it, and dispute it if it
// breaks the rules (an admin decides; a dispute that's rejected costs the stake, like every dispute).
function LiftPrVideo({ pr, mine, name, flash }) {
  const [url, setUrl] = useState(null);
  const [disputing, setDisputing] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const watch = async () => {
    const result = await fetchLiftVideo(pr);
    if (!result.ok || !result.url) return flash(result.error || "Couldn't open the video.");
    setUrl(result.url);
  };
  const send = async () => {
    setBusy(true);
    const result = await disputeLiftVideo({ ...pr, reason });
    setBusy(false);
    if (!result.ok) return flash(result.error || "Couldn't send your dispute.");
    setDisputing(false);
    setReason("");
    flash("Thanks. An admin will review the video.");
  };

  return (
    <>
      <button type="button" onClick={watch} className="min-h-9 rounded-full border border-border-subtle px-3 text-xs font-bold text-foreground-secondary" data-testid="watch-pr-video">
        ▶ Watch
      </button>
      {!mine && (
        <button type="button" onClick={() => setDisputing(true)} className="min-h-9 rounded-full px-2 text-xs font-semibold text-muted-2 hover:text-foreground">
          Dispute
        </button>
      )}
      {url && <VideoLightbox url={url} onClose={() => setUrl(null)} />}
      {disputing && (
        <Sheet onClose={() => setDisputing(false)} label="Dispute this PR video">
          <div className="space-y-3 p-1">
            <p className="text-sm font-bold text-foreground">Dispute {name}&apos;s PR video?</p>
            <p className="text-meta text-muted">
              A PR video shows the plates loaded at the start, the full lift, and the one-time code at the end. An admin decides. If the video stands, you lose{" "}
              {DISPUTE_STAKE_POINTS} points.
            </p>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={MAX_REASON_LENGTH}
              rows={3}
              placeholder="What's wrong with it?"
              aria-label="Reason"
              className="w-full rounded-xl border border-border-subtle bg-background p-3 text-sm text-foreground placeholder:text-muted-2"
            />
            <SheetButton danger onClick={send} disabled={busy || reason.trim().length < 5}>
              {busy ? "Sending…" : "Send dispute"}
            </SheetButton>
            <SheetButton onClick={() => setDisputing(false)}>Cancel</SheetButton>
          </div>
        </Sheet>
      )}
    </>
  );
}

// Search by name, with Follow / Request, Report and Block on each person.
function FindPeople({ onClose }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState(null);
  const [menu, setMenu] = useState(null); // { person, step: "menu" | "report" | "block" }
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);

  const search = async (e) => {
    e.preventDefault();
    if (q.trim().length < 2) return setError("Type at least 2 letters.");
    setError(null);
    setSearching(true);
    const data = await socialGet({ q: q.trim() });
    setSearching(false);
    if (!data.ok || data.available === false) return setError(data.error || "Couldn't search right now.");
    setResults(data.people || []);
  };

  const report = async (reason, note) => {
    await submitReport({ kind: "member", itemId: menu.person.id, itemLabel: menu.person.name, reason, details: note || null });
    setMenu(null);
    setDone("Thanks. We'll review it.");
  };

  const blockPerson = async () => {
    setBusy(true);
    const result = await socialPost("block", { userId: menu.person.id });
    setBusy(false);
    if (result.ok) setResults((r) => (r || []).filter((p) => p.id !== menu.person.id));
    setDone(result.ok ? `${menu.person.name} is blocked.` : result.error || "Couldn't block. Try again.");
    setMenu(null);
  };

  return (
    <>
      <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/60 sm:items-center" onClick={onClose}>
        <div
          role="dialog"
          aria-label="Find people"
          className="flex max-h-[85vh] w-full max-w-md flex-col rounded-t-2xl bg-surface p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:rounded-2xl"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-foreground">Find people</h3>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="flex h-11 w-11 items-center justify-center text-muted hover:text-foreground"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M18 6 6 18M6 6l12 12" strokeLinecap="round" />
              </svg>
            </button>
          </div>
          <form onSubmit={search} className="mt-2 flex gap-2">
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Name or username"
              aria-label="Name or username"
              className="min-h-11 min-w-0 flex-1 rounded-full border border-border-subtle bg-background px-4 text-sm text-foreground placeholder:text-muted-2"
            />
            <button
              type="submit"
              disabled={searching}
              className="min-h-11 rounded-full bg-rival-red px-4 text-sm font-bold text-white disabled:opacity-50"
            >
              Search
            </button>
          </form>
          {error && <p className="mt-2 text-meta text-rival-red">{error}</p>}
          {done && (
            <p className="mt-2 text-meta text-emerald-400" role="status">
              {done}
            </p>
          )}
          <div className="mt-2 min-h-0 flex-1 overflow-y-auto">
            {results && results.length === 0 && <p className="py-6 text-center text-meta text-muted-2">No one found.</p>}
            {results && results.length > 0 && (
              <ul className="divide-y divide-border-subtle" aria-label="Search results">
                {results.map((p) => (
                  <PersonRow key={p.id} person={p}>
                    <FollowButton person={p} />
                    <button
                      type="button"
                      aria-label={`More options for ${p.name}`}
                      onClick={() => setMenu({ person: p, step: "menu" })}
                      className="-mr-2 flex h-11 w-9 shrink-0 items-center justify-center text-muted hover:text-foreground"
                    >
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                        <circle cx="12" cy="5" r="1.8" />
                        <circle cx="12" cy="12" r="1.8" />
                        <circle cx="12" cy="19" r="1.8" />
                      </svg>
                    </button>
                  </PersonRow>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
      {menu?.step === "menu" && (
        <Sheet onClose={() => setMenu(null)} label="Options">
          <SheetButton danger onClick={() => setMenu({ ...menu, step: "report" })}>
            Report {menu.person.name}
          </SheetButton>
          <SheetButton danger onClick={() => setMenu({ ...menu, step: "block" })}>
            Block {menu.person.name}
          </SheetButton>
          <SheetButton onClick={() => setMenu(null)}>Cancel</SheetButton>
        </Sheet>
      )}
      {menu?.step === "report" && <ReportModal targetLabel={menu.person.name} onClose={() => setMenu(null)} onSubmit={report} />}
      {menu?.step === "block" && (
        <Confirm
          title={`Block ${menu.person.name}?`}
          body="You won't see each other's activity or comments, and any follow between you ends. They won't be told."
          confirmLabel="Block"
          busy={busy}
          onConfirm={blockPerson}
          onCancel={() => setMenu(null)}
        />
      )}
    </>
  );
}
