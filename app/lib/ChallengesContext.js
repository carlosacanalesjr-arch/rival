"use client";

import { createContext, useContext, useMemo, useState } from "react";
import { challenges as initialChallenges } from "@/app/lib/mockData";
import { useRemovedResults } from "@/app/lib/challengeFlags";
import { resultKey } from "@/app/lib/challengeFlagReasons";

const ChallengesContext = createContext(null);

function recalcRanks(list) {
  return [...list]
    .sort((a, b) => b.score - a.score)
    .map((entry, i) => ({ ...entry, rank: i + 1 }));
}

function withSelfAdded(list) {
  if (list.some((e) => e.isSelf)) return recalcRanks(list);
  return recalcRanks([
    ...list,
    { id: "self", name: "You", initials: "YO", score: 0, isSelf: true },
  ]);
}

function withSelfRemoved(list) {
  return recalcRanks(list.filter((e) => !e.isSelf));
}

function withSelfScore(list, score, proof) {
  const exists = list.some((e) => e.isSelf);
  const next = exists
    ? list.map((e) => (e.isSelf ? { ...e, score, proof } : e))
    : [...list, { id: "self", name: "You", initials: "YO", score, isSelf: true, proof }];
  return recalcRanks(next);
}

export function ChallengesProvider({ children }) {
  const [challenges, setChallenges] = useState(() =>
    initialChallenges.map((c) => ({ ...c, leaderboard: recalcRanks(c.leaderboard) }))
  );

  const joinChallenge = (id) => {
    setChallenges((prev) =>
      prev.map((c) =>
        c.id !== id || c.joined
          ? c
          : { ...c, joined: true, participants: c.participants + 1, leaderboard: withSelfAdded(c.leaderboard) }
      )
    );
  };

  // Leaving wipes everything this user had on the challenge — their leaderboard entry (and with
  // it any submitted result + proof photo) and their progress — so re-joining starts fresh.
  const leaveChallenge = (id) => {
    setChallenges((prev) =>
      prev.map((c) =>
        c.id !== id || !c.joined
          ? c
          : {
              ...c,
              joined: false,
              progress: 0,
              participants: Math.max(0, c.participants - 1),
              leaderboard: withSelfRemoved(c.leaderboard),
            }
      )
    );
  };

  // `proof` is { photoUrl, verification: "confirmed" | "needs_review", detectedValue } —
  // the photo attached to this submission and what the (mock) image analysis made of it.
  const submitResult = (id, score, proof) => {
    setChallenges((prev) =>
      prev.map((c) => (c.id === id ? { ...c, leaderboard: withSelfScore(c.leaderboard, score, proof) } : c))
    );
  };

  // Results an admin reviewed and marked invalid (see /admin/flags) are dropped from every
  // leaderboard and the remaining entries re-ranked.
  const removedKeys = useRemovedResults();
  const visibleChallenges = useMemo(() => {
    if (removedKeys.size === 0) return challenges;
    return challenges.map((c) => {
      const kept = c.leaderboard.filter((e) => !removedKeys.has(resultKey(c.id, e.id)));
      return kept.length === c.leaderboard.length ? c : { ...c, leaderboard: recalcRanks(kept) };
    });
  }, [challenges, removedKeys]);

  return (
    <ChallengesContext.Provider value={{ challenges: visibleChallenges, joinChallenge, leaveChallenge, submitResult }}>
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
