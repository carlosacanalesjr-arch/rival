"use client";

import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/app/lib/AuthContext";

// Client side of /api/challenge-flags — same shape as ReportsContext.js: plain fetch helpers plus
// small self-contained hooks, no Provider needed.

// Returns { ok: true } | { ok: false, alreadyFlagged?: true, error }.
export async function submitFlag(data) {
  try {
    const res = await fetch("/api/challenge-flags", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    if (res.status === 409) return { ok: false, alreadyFlagged: true };
    if (!res.ok) {
      const { error } = await res.json().catch(() => ({}));
      return { ok: false, error: error || "Couldn't submit the flag. Try again." };
    }
    return { ok: true };
  } catch (err) {
    console.error(err);
    return { ok: false, error: "Couldn't submit the flag. Check your connection and try again." };
  }
}

// Keys (`challengeId:entryId`) of results the signed-in member has already flagged.
export function useMyFlags() {
  const { user } = useAuth();
  const [keys, setKeys] = useState(() => new Set());

  useEffect(() => {
    if (!user?.email) return;
    let cancelled = false;
    fetch("/api/challenge-flags?scope=mine", { headers: { "x-user-email": user.email } })
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => {
        if (!cancelled) setKeys(new Set(data));
      })
      .catch((err) => console.error(err));
    return () => {
      cancelled = true;
    };
  }, [user?.email]);

  const markFlagged = useCallback((key) => setKeys((prev) => new Set(prev).add(key)), []);
  return { flaggedKeys: keys, markFlagged };
}

// Keys of results an admin marked invalid — public, used to drop them from every leaderboard.
export function useRemovedResults() {
  const [keys, setKeys] = useState(() => new Set());

  useEffect(() => {
    let cancelled = false;
    fetch("/api/challenge-flags?scope=removed")
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => {
        if (!cancelled) setKeys(new Set(data));
      })
      .catch((err) => console.error(err));
    return () => {
      cancelled = true;
    };
  }, []);

  return keys;
}

// Admin review queue. Gated server-side to trainer/admin emails; the page using it is also
// behind the trainer-only /admin layout.
export function useFlaggedResults() {
  const { user } = useAuth();
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!user?.email) return;
    let cancelled = false;
    fetch("/api/challenge-flags", { headers: { "x-user-email": user.email } })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((data) => {
        if (cancelled) return;
        setResults(data);
        setLoading(false);
      })
      .catch((err) => {
        console.error(err);
        if (cancelled) return;
        setError("Couldn't load flagged results.");
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user?.email]);

  // decision: "valid" | "invalid". Not optimistic — removing a result from the queue before the
  // server confirms would hide a failed review from the admin.
  const review = async (key, decision) => {
    if (!user?.email) return { ok: false };
    try {
      const res = await fetch(`/api/challenge-flags/${encodeURIComponent(key)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "x-user-email": user.email },
        body: JSON.stringify({ decision }),
      });
      if (!res.ok) return { ok: false };
      setResults((prev) => prev.filter((r) => r.key !== key));
      return { ok: true };
    } catch (err) {
      console.error(err);
      return { ok: false };
    }
  };

  return { results, loading, error, review };
}
