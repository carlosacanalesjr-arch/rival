"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import TopBar from "@/app/components/TopBar";
import BottomNav from "@/app/components/BottomNav";
import Evidence from "@/app/components/disputes/Evidence";
import { useAuth } from "@/app/lib/AuthContext";
import { useChallenges } from "@/app/lib/ChallengesContext";
import { formatDeadline, loadJudging, voteOnDispute } from "@/app/lib/disputesClient";
import { JUDGE_REWARD_POINTS, VOTE_NOT_VALID, VOTE_VALID } from "@/app/lib/challengeDisputes";

// Disputes the member was picked to judge (app/lib/challengeDisputes.js): the evidence and the
// reason (never who filed it), and a Valid / Not valid vote.
function Case({ item, onVoted }) {
  const [sending, setSending] = useState(null);
  const [error, setError] = useState(null);
  const vote = async (choice) => {
    setSending(choice);
    setError(null);
    const result = await voteOnDispute(item.id, choice);
    setSending(null);
    if (!result.ok) return setError(result.error);
    onVoted();
  };
  return (
    <article className="rounded-2xl border border-border-subtle bg-surface p-4">
      <p className="text-label uppercase text-muted-2">{item.challengeTitle}</p>
      <p className="mt-1 flex items-center gap-2 text-sm font-bold text-foreground">
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-surface-raised text-xs">{item.accusedInitials}</span>
        {item.accusedName}&apos;s result
      </p>
      <div className="mt-3">
        <Evidence evidence={item.evidence} unit={item.unit} />
      </div>
      <div className="mt-3 rounded-xl bg-background px-3 py-2.5">
        <p className="text-[10px] font-bold uppercase tracking-wide text-muted-2">Reason it was disputed</p>
        <p className="mt-1 text-sm text-foreground-secondary">&ldquo;{item.reason}&rdquo;</p>
      </div>
      {item.open ? (
        <>
          <p className="mt-3 text-meta text-muted-2">
            Is this result valid? Vote by {formatDeadline(item.voteBy)}. You earn {JUDGE_REWARD_POINTS} point
            {JUDGE_REWARD_POINTS === 1 ? "" : "s"} for voting.
          </p>
          {error && <p className="mt-2 text-xs text-rival-red">{error}</p>}
          <div className="mt-3 flex gap-2">
            <button onClick={() => vote(VOTE_VALID)} disabled={sending !== null} className="btn btn-secondary flex-1">
              {sending === VOTE_VALID ? "Saving…" : "Valid"}
            </button>
            <button onClick={() => vote(VOTE_NOT_VALID)} disabled={sending !== null} className="btn btn-primary flex-1">
              {sending === VOTE_NOT_VALID ? "Saving…" : "Not valid"}
            </button>
          </div>
        </>
      ) : (
        <p className="mt-3 text-meta font-semibold text-foreground-secondary">
          You voted {item.myVote === VOTE_VALID ? "Valid" : "Not valid"}. Thanks for judging.
        </p>
      )}
    </article>
  );
}

export default function JudgingScreen() {
  const { user, initializing } = useAuth();
  const { refresh } = useChallenges();
  const [state, setState] = useState({ loading: true, cases: [], error: null });
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (initializing || !user) return;
    let cancelled = false;
    loadJudging().then((result) => {
      if (!cancelled) setState({ loading: false, cases: result.ok ? result.cases : [], error: result.ok ? null : result.error });
    });
    return () => {
      cancelled = true;
    };
  }, [initializing, user, version]);

  return (
    <div className="flex min-h-screen flex-1 flex-col bg-background">
      <TopBar />
      <main className="mx-auto w-full max-w-md flex-1 px-4 pb-24 pt-5">
        <h1 className="text-xl font-extrabold text-foreground">Judging</h1>
        <p className="mt-1 text-sm text-muted-2">
          You finished a challenge where a result was disputed, so you were picked to help decide. Look at the evidence
          and vote honestly.
        </p>
        <div className="mt-4 space-y-3">
          {!initializing && !user && (
            <p className="rounded-2xl border border-border-subtle bg-surface p-4 text-sm text-muted-2">
              <Link href="/login" className="font-semibold text-rival-red">
                Sign in
              </Link>{" "}
              to see your judging.
            </p>
          )}
          {user && state.loading && <p className="rounded-2xl border border-border-subtle bg-surface p-4 text-sm text-muted-2">Loading…</p>}
          {state.error && <p className="rounded-2xl border border-border-subtle bg-surface p-4 text-sm text-rival-red">{state.error}</p>}
          {user && !state.loading && !state.error && state.cases.length === 0 && (
            <p className="rounded-2xl border border-border-subtle bg-surface p-4 text-sm text-muted-2">Nothing to judge right now.</p>
          )}
          {state.cases.map((item) => (
            <Case
              key={item.id}
              item={item}
              onVoted={() => {
                setVersion((v) => v + 1);
                refresh();
              }}
            />
          ))}
        </div>
      </main>
      <BottomNav />
    </div>
  );
}
