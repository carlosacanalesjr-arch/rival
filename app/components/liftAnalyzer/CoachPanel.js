"use client";

import { useEffect, useState } from "react";
import { authFetch } from "@/app/lib/authFetch";
import { AI_DISCLAIMER } from "@/app/lib/liftAnalyzer/liftConfig";
import { summaryNumbers } from "@/app/lib/liftAnalyzer/metrics";

// "Get coaching tips" (lift analyzer phase 2): sends only the numbers to the server, which asks
// Claude for 2-4 tips. Shows how many AI analyses are left this month.
export default function CoachPanel({ result, tips: savedTips, onTips }) {
  const [status, setStatus] = useState(null); // GET /api/lift-analyzer/coach
  const [tips, setTips] = useState(savedTips || null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    let live = true;
    authFetch("/api/lift-analyzer/coach")
      .then((r) => (r.ok ? r.json() : { enabled: false }))
      .catch(() => ({ enabled: false }))
      .then((s) => live && setStatus(s));
    return () => {
      live = false;
    };
  }, []);

  if (!status?.enabled && !tips?.length) return null;

  const outOfAnalyses = status && !status.unlimited && status.remaining === 0;

  const ask = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await authFetch("/api/lift-analyzer/coach", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ numbers: summaryNumbers(result) }),
      });
      const body = await res.json().catch(() => ({}));
      if (body.remaining !== undefined) setStatus((s) => ({ ...s, remaining: body.remaining }));
      if (!res.ok || !Array.isArray(body.tips)) {
        setError(body.error || "Couldn't get coaching tips right now. Try again.");
        return;
      }
      setTips(body.tips);
      onTips?.(body.tips);
    } catch {
      setError("Couldn't reach the coach. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-2xl border border-border-subtle bg-surface p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-bold text-foreground">Coaching tips</p>
          {status?.enabled && (
            <p className="mt-0.5 text-[11px] text-muted-2">
              {status.unlimited
                ? "Unlimited (trainer account)"
                : `${status.remaining} of ${status.limit} AI analyses left this month`}
            </p>
          )}
        </div>
        <span className="shrink-0 rounded-full bg-rival-red/15 px-2 py-0.5 text-[10px] font-bold text-rival-red">AI</span>
      </div>

      {tips?.length ? (
        <ul className="mt-3 space-y-2">
          {tips.map((tip, i) => (
            <li key={i} className="flex gap-2 text-sm text-foreground-secondary">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-rival-red" aria-hidden />
              <span>{tip}</span>
            </li>
          ))}
        </ul>
      ) : status?.enabled ? (
        status.configured ? (
          <>
            <p className="mt-3 text-xs text-muted-2">
              Only the numbers above are sent, never your video. Each request uses one of this month&apos;s analyses.
            </p>
            <button
              onClick={ask}
              disabled={busy || outOfAnalyses}
              className="mt-3 w-full rounded-full bg-rival-red py-2.5 text-sm font-bold text-white disabled:opacity-50"
            >
              {busy ? "Your coach is looking…" : outOfAnalyses ? "No analyses left this month" : "Get coaching tips"}
            </button>
          </>
        ) : (
          <p className="mt-3 text-xs text-muted-2">Coaching tips aren&apos;t set up yet.</p>
        )
      ) : null}

      {error && <p className="mt-2 text-xs font-semibold text-rival-red">{error}</p>}
      <p className="mt-3 text-[11px] text-muted-2">{AI_DISCLAIMER}</p>
    </section>
  );
}
