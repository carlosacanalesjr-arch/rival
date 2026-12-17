"use client";

import { useCallback, useEffect, useState } from "react";
import { authFetch } from "@/app/lib/authFetch";
import { requestPointsCheck } from "@/app/lib/pointsCheck";

// Client side of challenge disputes (rules in app/lib/challengeDisputes.js; the server enforces
// all of them in app/lib/server/disputeStore.js).

async function call(url, { method = "GET", body } = {}) {
  try {
    const res = await authFetch(url, {
      method,
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: data.error || "Something went wrong. Try again." };
    return { ok: true, ...data };
  } catch {
    return { ok: false, error: "Couldn't reach the server. Check your connection and try again." };
  }
}

// The signed-in member's dispute view for one challenge: { window, canDispute, mine, againstMe,
// underReview, finalized }. Only fetched once `enabled` (the challenge has ended and they're in it).
export function useChallengeDisputes(challengeId, enabled) {
  const [state, setState] = useState({ loading: true, data: null });
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    call(`/api/disputes?challenge=${encodeURIComponent(challengeId)}`).then((result) => {
      if (!cancelled) setState({ loading: false, data: result.ok ? result : null });
    });
    return () => {
      cancelled = true;
    };
  }, [challengeId, enabled, version]);

  return { ...state, reload };
}

export const fileDispute = (challengeId, accusedEntryId, reason) =>
  call("/api/disputes", { method: "POST", body: { challengeId, accusedEntryId, reason } });

export const appealDispute = (disputeId, reason) =>
  call(`/api/disputes/${encodeURIComponent(disputeId)}/appeal`, { method: "POST", body: { reason } });

// Judging earns points: the points pop-up checks right after.
export const voteOnDispute = async (disputeId, vote) => {
  const result = await call(`/api/disputes/${encodeURIComponent(disputeId)}/vote`, { method: "POST", body: { vote } });
  if (result.ok) requestPointsCheck();
  return result;
};

export const loadJudging = () => call("/api/disputes/judging");

export const loadAdminDisputes = () => call("/api/admin/disputes");

export const decideDispute = (disputeId, outcome) =>
  call(`/api/admin/disputes/${encodeURIComponent(disputeId)}`, { method: "POST", body: { outcome } });

// "Dec 16, 3:00 PM" in Central time (when windows close).
export const formatDeadline = (ms) =>
  new Date(ms).toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " CT";
