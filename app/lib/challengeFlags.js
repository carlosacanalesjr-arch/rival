"use client";

import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/app/lib/AuthContext";

// Client side of /api/challenge-flags — same shape as ReportsContext.js: plain fetch helpers plus
// small self-contained hooks, no Provider needed.

// data: { challengeId, entryId, reason, note }. The server snapshots the flagged result itself.
// Returns { ok: true } | { ok: false, alreadyFlagged?: true, error }.
export async function submitFlag(data, user) {
  try {
    const res = await fetch("/api/challenge-flags", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-user-id": user?.id ?? "", "x-user-email": user?.email ?? "" },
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

// Admin: every user with a penalty on record, most penalties first.
export function usePenaltyHistory(refreshKey) {
  const { user } = useAuth();
  const [history, setHistory] = useState([]);

  useEffect(() => {
    if (!user?.email) return;
    let cancelled = false;
    fetch("/api/admin/penalties", { headers: { "x-user-email": user.email } })
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => {
        if (!cancelled) setHistory(data);
      })
      .catch((err) => console.error(err));
    return () => {
      cancelled = true;
    };
  }, [user?.email, refreshKey]);

  return history;
}

// The signed-in user's notifications (newest first). Opening the list marks them all read.
export function useNotifications() {
  const { user } = useAuth();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    const headers = { "x-user-id": user.id, "x-user-email": user.email };
    fetch("/api/notifications", { headers })
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => {
        if (cancelled) return;
        setItems(data);
        setLoading(false);
        if (data.some((n) => !n.read)) fetch("/api/notifications", { method: "PATCH", headers }).catch(console.error);
      })
      .catch((err) => {
        console.error(err);
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

  return { items, loading: Boolean(user) && loading };
}
