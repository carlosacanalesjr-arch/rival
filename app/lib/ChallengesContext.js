"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { challenges as seedChallenges } from "@/app/lib/mockData";
import { useAuth } from "@/app/lib/AuthContext";
import { getInitials } from "@/app/lib/initials";
import { resultKey } from "@/app/lib/challengeFlagReasons";
import { isChallengeEnded, isChallengeOpen } from "@/app/lib/challengeDates";

// Challenge definitions come from mockData.js; everything the signed-in user does with them
// (join, submit, leave, points) is stored server-side via /api/challenges/* — see
// app/lib/server/challengeStore.js for the points rules. This context keeps a client copy of
// that state and exposes actions that call the API.
const ChallengesContext = createContext(null);

export function authHeaders(user) {
  return user ? { "x-user-id": user.id, "x-user-email": user.email } : {};
}

async function callApi(url, { method = "GET", user, body } = {}) {
  try {
    const res = await fetch(url, {
      method,
      headers: { ...authHeaders(user), ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: data.error || "Something went wrong. Try again." };
    return { ok: true, ...data };
  } catch (err) {
    console.error(err);
    return { ok: false, error: "Couldn't reach the server. Check your connection and try again." };
  }
}

const EMPTY_STATE = { counts: {}, removed: [], me: null };

export function ChallengesProvider({ children }) {
  const { user, initializing } = useAuth();
  const [serverState, setServerState] = useState(EMPTY_STATE);
  const [loaded, setLoaded] = useState(false);
  // Bumped after any change that affects a leaderboard, so open detail pages refetch.
  const [version, setVersion] = useState(0);

  const refresh = useCallback(async () => {
    const result = await callApi("/api/challenges/state", { user });
    if (result.ok) {
      setServerState({ counts: result.counts || {}, removed: result.removed || [], me: result.me });
    }
    setLoaded(true);
  }, [user]);

  useEffect(() => {
    if (initializing) return;
    let cancelled = false;
    callApi("/api/challenges/state", { user }).then((result) => {
      if (cancelled) return;
      if (result.ok) setServerState({ counts: result.counts || {}, removed: result.removed || [], me: result.me });
      setLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, [user, initializing]);

  const participations = useMemo(() => serverState.me?.participations || {}, [serverState.me]);

  const challenges = useMemo(() => {
    const removed = new Set(serverState.removed);
    return seedChallenges.map((c) => {
      const mine = participations[c.id] || null;
      return {
        ...c,
        // `leaderboard` here is only the seeded rows (used by athlete profiles); the live,
        // ranked board for a challenge comes from useChallengeLeaderboard.
        leaderboard: c.leaderboard.filter((e) => !e.isSelf && !removed.has(resultKey(c.id, e.id))),
        joined: Boolean(mine),
        myResult: mine,
        disqualified: Boolean(mine?.disqualified),
        progress: mine ? (mine.score != null ? 100 : 0) : c.progress,
        participants: c.participants + (serverState.counts[c.id] || 0),
        ended: isChallengeEnded(c),
        open: isChallengeOpen(c),
      };
    });
  }, [participations, serverState.counts, serverState.removed]);

  const applyParticipation = (id, participation, points) => {
    setServerState((prev) => {
      const me = prev.me || { participations: {}, points: 0, unread: 0 };
      const next = { ...me.participations };
      if (participation) next[id] = participation;
      else delete next[id];
      return {
        ...prev,
        counts: {
          ...prev.counts,
          [id]: Math.max(0, (prev.counts[id] || 0) + (participation && !me.participations[id] ? 1 : !participation && me.participations[id] ? -1 : 0)),
        },
        me: { ...me, participations: next, points: points ?? me.points },
      };
    });
    setVersion((v) => v + 1);
  };

  const joinChallenge = async (id) => {
    if (!user) return { ok: false, needsLogin: true };
    const result = await callApi(`/api/challenges/${id}/participation`, {
      method: "POST",
      user,
      body: { name: user.firstName, initials: getInitials(user) },
    });
    if (result.ok) applyParticipation(id, result.participation, result.points);
    return result;
  };

  const leaveChallenge = async (id) => {
    const result = await callApi(`/api/challenges/${id}/participation`, { method: "DELETE", user });
    if (result.ok) applyParticipation(id, null, result.points);
    return result;
  };

  // `proof` is { photoUrl, verification: "confirmed" | "needs_review", detectedValue }.
  const submitResult = async (id, score, proof) => {
    const result = await callApi(`/api/challenges/${id}/result`, {
      method: "POST",
      user,
      body: { score, ...proof },
    });
    if (result.ok) applyParticipation(id, result.participation, result.points);
    return result;
  };

  const markNotificationsRead = () =>
    setServerState((prev) => (prev.me ? { ...prev, me: { ...prev.me, unread: 0 } } : prev));

  return (
    <ChallengesContext.Provider
      value={{
        challenges,
        loaded,
        points: serverState.me?.points ?? 0,
        unreadNotifications: serverState.me?.unread ?? 0,
        leaderboardVersion: version,
        joinChallenge,
        leaveChallenge,
        submitResult,
        refresh,
        markNotificationsRead,
      }}
    >
      {children}
    </ChallengesContext.Provider>
  );
}

export function useChallenges() {
  const ctx = useContext(ChallengesContext);
  if (!ctx) {
    throw new Error("useChallenges must be used within a ChallengesProvider");
  }
  return ctx;
}

// Live ranked leaderboard for one challenge. Only fetched once the user has joined (the server
// refuses otherwise); refetches whenever this user's participation changes.
export function useChallengeLeaderboard(challengeId, enabled) {
  const { user } = useAuth();
  const { leaderboardVersion } = useChallenges();
  const [state, setState] = useState({ entries: [], finalized: false, loading: true, error: null });

  useEffect(() => {
    if (!enabled || !user) return;
    let cancelled = false;
    callApi(`/api/challenges/${challengeId}/leaderboard`, { user }).then((result) => {
      if (cancelled) return;
      setState(
        result.ok
          ? { entries: result.entries, finalized: result.finalized, loading: false, error: null }
          : { entries: [], finalized: false, loading: false, error: result.error }
      );
    });
    return () => {
      cancelled = true;
    };
  }, [challengeId, enabled, user, leaderboardVersion]);

  return state;
}
