"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { challenges as seedChallenges } from "@/app/lib/mockData";
import { useAuth } from "@/app/lib/AuthContext";
import { getInitials } from "@/app/lib/initials";
import { authFetch } from "@/app/lib/authFetch";
import { requestPointsCheck } from "@/app/lib/pointsCheck";
import { resultKey } from "@/app/lib/challengeFlagReasons";
import { isChallengeEnded, isChallengeNotStarted, isChallengeOpen } from "@/app/lib/challengeDates";
import {
  currentRunningGoalChallenges,
  getRunningGoalChallenge,
  isRunningGoalJoinable,
  isRunningGoalUpcoming,
  nextRunningGoalChallenges,
} from "@/app/lib/runningGoals";
import {
  applyCompetitiveOverrides,
  applyMaxRepOverrides,
  currentCompetitiveStrengthChallenges,
  getCompetitiveStrengthChallenge,
  isTrainingChallenge,
  trainingProgress,
} from "@/app/lib/strengthChallenges";
import { currentHyroxTestChallenges, getHyroxTestChallenge } from "@/app/lib/hyroxTests";
import { DEFAULT_VIDEO_RETENTION_DAYS } from "@/app/lib/videoRetention";
import { applyDekaOverrides, currentDekaTestChallenges, getDekaTestChallenge } from "@/app/lib/dekaTests";
import { applyWallBallOverrides, currentWallBallChallenges, getWallBallChallenge } from "@/app/lib/hyroxWallBalls";
import { applyGoalSportOverrides } from "@/app/lib/runningGoals";
import { isCustomJoinable, isPublished, setChallengeData, withControls } from "@/app/lib/customChallenges";
import { registeredChallenge, registeredChallenges } from "@/app/lib/challengeRegistry";
import { supabase } from "@/app/lib/supabase";
import { applyChallengePins } from "@/app/lib/challengeLayout";
import { applyCatalogOverrides, currentCatalogChallenges, getCatalogChallenge } from "@/app/lib/testCatalog";
import { applySafetyConfig } from "@/app/lib/safetyPrep";
import { applyGuideVideos } from "@/app/lib/guideVideos";
import { applyReadyConfig } from "@/app/lib/readyTest";
import { applySimsConfig } from "@/app/lib/hyroxSims";
import { isFormatOff } from "@/app/lib/challengeFormats";
import { applyHomeSportMap } from "@/app/lib/homeSports";

// Custom challenges, the admin's pause / hide / end-early controls and template edits (Admin >
// Challenges; supabase/migrations/20270101000000_challenge_builder.sql). Each read fails quietly
// before the migration is run, and the app then shows only the code-made challenges.
async function loadChallengeData() {
  const read = async (table, columns) => {
    try {
      const { data, error } = await supabase.from(table).select(columns);
      return error ? null : data || [];
    } catch {
      return null;
    }
  };
  const [rows, controls, templates] = await Promise.all([
    read("custom_challenges", "id, def, visibility, publish_at, paused, hidden, ended_early_at"),
    read("challenge_controls", "challenge_id, paused, hidden, ended_early_at"),
    read("challenge_templates", "key, data"),
  ]);
  if (templates) {
    const byKey = Object.fromEntries(templates.map((r) => [r.key, r.data || {}]));
    applyGoalSportOverrides(byKey.goal_sports || {});
    applyCompetitiveOverrides(byKey.strength_competitive || {});
    applyDekaOverrides(byKey.deka_tests || {});
    applyWallBallOverrides(byKey.hyrox_wall_balls || {});
    applyMaxRepOverrides(byKey.strength_max_tests || {});
    applyChallengePins(byKey.challenge_pins || {});
    applyCatalogOverrides(byKey.challenge_tests || {});
    applySafetyConfig(byKey.safety_prep || {});
    applyGuideVideos(byKey.guide_videos || {});
    applyReadyConfig(byKey.kairos_ready || {});
    applySimsConfig(byKey.hyrox_sims || {});
    applyHomeSportMap(byKey.home_sport_map || null);
  }
  // The trainer's account also reads drafts; they're filtered out below (isPublished).
  setChallengeData({ rows: rows || [], controls: controls || [] });
  return Boolean(rows || controls || templates);
}

// Challenge definitions come from mockData.js; everything the signed-in user does with them
// (join, submit, leave, points) is stored server-side via /api/challenges/* — see
// app/lib/server/challengeStore.js for the points rules. This context keeps a client copy of
// that state and exposes actions that call the API.
const ChallengesContext = createContext(null);

// `user` is only used as a dependency signal by callers; identity itself travels as the
// verified Supabase access token that authFetch attaches.
async function callApi(url, { method = "GET", body } = {}) {
  try {
    const res = await authFetch(url, {
      method,
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ...data, ok: false, error: data.error || "Something went wrong. Try again." };
    return { ok: true, ...data };
  } catch (err) {
    console.error(err);
    return { ok: false, error: "Couldn't reach the server. Check your connection and try again." };
  }
}

const EMPTY_STATE = { counts: {}, removed: [], me: null, videoRetentionDays: DEFAULT_VIDEO_RETENTION_DAYS };

export function ChallengesProvider({ children }) {
  const { user, initializing } = useAuth();
  const adminPreview = Boolean(user?.isTrainer);
  const [serverState, setServerState] = useState(EMPTY_STATE);
  const [loaded, setLoaded] = useState(false);
  // Bumped after any change that affects a leaderboard, so open detail pages refetch.
  const [version, setVersion] = useState(0);
  // Bumped when custom challenges / controls / templates load, so definitions rebuild.
  const [registryLoads, setRegistryLoads] = useState(0);

  // Nothing loads for a signed-out visitor: they only see the welcome and auth screens.
  useEffect(() => {
    if (initializing || !user) return;
    let cancelled = false;
    loadChallengeData().then(() => {
      if (!cancelled) setRegistryLoads((n) => n + 1);
    });
    return () => {
      cancelled = true;
    };
  }, [user, initializing]);

  // After an admin edit (e.g. the DEKA movement standard): reload the definitions.
  const reloadChallengeDefinitions = useCallback(async () => {
    await loadChallengeData();
    setRegistryLoads((n) => n + 1);
  }, []);

  const refresh = useCallback(async () => {
    const result = await callApi("/api/challenges/state");
    if (result.ok) {
      setServerState({ counts: result.counts || {}, removed: result.removed || [], me: result.me, videoRetentionDays: result.videoRetentionDays || DEFAULT_VIDEO_RETENTION_DAYS });
    }
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (initializing || !user) return;
    let cancelled = false;
    callApi("/api/challenges/state").then((result) => {
      if (cancelled) return;
      if (result.ok) setServerState({ counts: result.counts || {}, removed: result.removed || [], me: result.me, videoRetentionDays: result.videoRetentionDays || DEFAULT_VIDEO_RETENTION_DAYS });
      setLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, [user, initializing]);

  const participations = useMemo(() => serverState.me?.participations || {}, [serverState.me]);

  // Running mileage goals aren't in mockData.js: this and next week's and month's come from
  // runningGoals.js (next ones are open to join until they start), plus any past
  // ones the member took part in (for results and badges). Recomputed when the server state
  // changes, which also picks up a new week or month.
  const definitions = useMemo(() => {
    // Competitive Strength challenges run monthly the same way (this month's and next month's).
    // Custom ones (Admin > Challenges) once published; hidden ones only to members already in them.
    // Trainer/admin accounts (not while viewing as a member) also get drafts and hidden ones, marked
    // "Admin preview" (memberHiddenReason in challengeLayout.js).
    void registryLoads;
    const visible = (c) => adminPreview || !c.hidden || Boolean(participations[c.id]);
    const custom = registeredChallenges().filter((c) => (adminPreview || isPublished(c)) && visible(c));
    const current = [
      ...currentRunningGoalChallenges(),
      ...nextRunningGoalChallenges(),
      ...currentCompetitiveStrengthChallenges(),
      ...currentHyroxTestChallenges(),
      ...currentDekaTestChallenges(),
      ...currentWallBallChallenges(),
      ...currentCatalogChallenges(),
    ]
      // Formats the admin switched off (challengeFormats.js): only members already in one keep it.
      .filter((c) => !isFormatOff(c) || Boolean(participations[c.id]))
      .map(withControls);
    const seeds = seedChallenges.map(withControls);
    const known = new Set([...seeds, ...current, ...custom].map((c) => c.id));
    const past = Object.keys(participations)
      .filter((id) => !known.has(id))
      .map((id) => {
        const builtIn = getRunningGoalChallenge(id) || getCompetitiveStrengthChallenge(id) || getHyroxTestChallenge(id) || getDekaTestChallenge(id) || getWallBallChallenge(id) || getCatalogChallenge(id);
        return builtIn ? withControls(builtIn) : registeredChallenge(id);
      })
      .filter(Boolean);
    return [...seeds, ...current, ...custom, ...past].filter(visible);
  }, [participations, registryLoads, adminPreview]);

  const challenges = useMemo(() => {
    const removed = new Set(serverState.removed);
    return definitions.map((c) => {
      const mine = participations[c.id] || null;
      const runningGoal = c.kind === "running-goal";
      // Strength training challenges: progress toward their target, from the member's logs.
      const training = isTrainingChallenge(c) ? trainingProgress(c, mine?.logs || [], mine) : null;
      return {
        ...c,
        // `leaderboard` here is only the seeded rows (used by athlete profiles); the live,
        // ranked board for a challenge comes from useChallengeLeaderboard.
        leaderboard: c.leaderboard.filter((e) => !e.isSelf && !removed.has(resultKey(c.id, e.id))),
        joined: Boolean(mine),
        myResult: mine,
        disqualified: Boolean(mine?.disqualified),
        progress: training
          ? training.percent
          : mine
          ? runningGoal
            ? Math.min(100, Math.round(((mine.score || 0) / c.goalAmount) * 100))
            : mine.score != null
              ? 100
              : 0
          : c.progress,
        // Running goals: reached the goal (the completion badge).
        // Strength training challenges: reached the target (the completion badge).
        // The 100-day challenge: from today's progress (a rest pass can finish it overnight).
        completed:
          c.liftLog
            ? false
            : runningGoal || training
            ? (Boolean(mine?.completedAt) || Boolean(training?.hundred?.completed)) && !mine?.disqualified
            : undefined,
        trainingProgress: training,
        participants: c.participants + (serverState.counts[c.id] || 0),
        ended: isChallengeEnded(c),
        open: isChallengeOpen(c),
        // Hasn't started yet (running goals: the week/month; others: before their start date).
        upcoming: runningGoal ? isRunningGoalUpcoming(c) : isChallengeNotStarted(c),
        // Whether Join works right now (running goals: only until they start; others: any time
        // before they end, including before they start).
        // Custom ones: until their join deadline. Paused or hidden: no.
        joinable:
          c.paused || c.hidden
            ? false
            : runningGoal
              ? isRunningGoalJoinable(c)
              : c.custom
                ? isCustomJoinable(c)
                : !isChallengeEnded(c),
      };
    });
  }, [definitions, participations, serverState.counts, serverState.removed]);

  const applyParticipation = (id, participation, points) => {
    setServerState((prev) => {
      const me = prev.me || { participations: {}, points: 0, spendable: 0, unread: 0 };
      const next = { ...me.participations };
      if (participation) next[id] = participation;
      else delete next[id];
      return {
        ...prev,
        counts: {
          ...prev.counts,
          [id]: Math.max(0, (prev.counts[id] || 0) + (participation && !me.participations[id] ? 1 : !participation && me.participations[id] ? -1 : 0)),
        },
        // Earning/losing applies to both balances, so move spendable by the same amount (the Shop
        // re-reads the exact figure from the server when it opens).
        me: {
          ...me,
          participations: next,
          points: points ?? me.points,
          spendable: Math.max(0, (me.spendable ?? 0) + (points != null ? points - me.points : 0)),
        },
      };
    });
    setVersion((v) => v + 1);
  };

  // Only called from the join screen (JoinWelcomeSheet.js), once the member tapped "I agree,
  // let's go": the server refuses a join without `agreed`.
  // `switchFrom`: the id of another tier of the same sport and week/month to move out of (one tier
  // per activity per period, runningGoals.js). Without it, joining a second tier comes back with
  // `tierConflict` for the app to ask "Switch to this one instead?".
  // `code`: a join code, for code-only custom challenges (Admin > Challenges).
  // `extra`: { competitionDivision } for challenges with divisions (HYROX Wall Balls: Open / Pro);
  // sent again after joining, it switches division (until the first result).
  const joinChallenge = async (id, source = null, switchFrom = null, code = null, extra = {}) => {
    if (!user) return { ok: false, needsLogin: true };
    const result = await callApi(`/api/challenges/${id}/participation`, {
      method: "POST",
      body: {
        name: user.firstName,
        initials: getInitials(user),
        agreed: true,
        ...(source ? { source } : {}),
        ...(switchFrom ? { switchFrom } : {}),
        ...(code && code.trim() ? { code: code.trim() } : {}),
        ...(extra?.competitionDivision ? { competitionDivision: extra.competitionDivision } : {}),
        ...(extra?.version ? { version: extra.version } : {}),
      },
    });
    if (result.ok) {
      if (result.switchedFrom) applyParticipation(result.switchedFrom, null, result.points);
      applyParticipation(id, result.participation, result.points);
      requestPointsCheck();
    }
    return result;
  };

  const leaveChallenge = async (id) => {
    const result = await callApi(`/api/challenges/${id}/participation`, { method: "DELETE" });
    if (result.ok) applyParticipation(id, null, result.points);
    return result;
  };

  // `proof` is { photoUrl, verification: "confirmed" | "needs_review", detectedValue }.
  const submitResult = async (id, score, proof) => {
    const result = await callApi(`/api/challenges/${id}/result`, {
      method: "POST",
      body: { score, ...proof },
    });
    if (result.ok) {
      applyParticipation(id, result.participation, result.points);
      requestPointsCheck();
    }
    return result;
  };

  // Running goals: log one run (miles, the day it happened, and { photoUrl, verification,
  // detectedValue }) or delete one. A run counts toward every open running challenge the member
  // has joined (the server returns each one it changed in `participations`, and the titles in
  // `countedToward`); deleting it takes it off all of them.
  const applyParticipations = (id, result) => {
    const changed = result.participations || { [id]: result.participation };
    for (const [challengeId, participation] of Object.entries(changed)) applyParticipation(challengeId, participation, result.points);
  };

  const logRun = async (id, miles, date, proof) => {
    const result = await callApi(`/api/challenges/${id}/runs`, { method: "POST", body: { miles, date, ...proof } });
    if (result.ok) {
      applyParticipations(id, result);
      requestPointsCheck();
    }
    return result;
  };

  const deleteRun = async (id, runId) => {
    const result = await callApi(`/api/challenges/${id}/runs?run=${encodeURIComponent(runId)}`, { method: "DELETE" });
    if (result.ok) applyParticipations(id, result);
    return result;
  };

  // Strength training challenges: log progress ({ value, date, photoUrl }) or delete a log.
  const logTraining = async (id, entry) => {
    const result = await callApi(`/api/challenges/${id}/logs`, { method: "POST", body: entry });
    if (result.ok) {
      // The mile a day also changes the running mileage challenges the run counted toward.
      applyParticipations(id, result);
      requestPointsCheck();
    }
    return result;
  };

  const deleteTrainingLog = async (id, logId) => {
    const result = await callApi(`/api/challenges/${id}/logs?log=${encodeURIComponent(logId)}`, { method: "DELETE" });
    if (result.ok) applyParticipations(id, result);
    return result;
  };

  // The 100-day challenge's community wall (app/lib/hundredDays.js): show yourself on it, or not.
  const setWallOptIn = async (id, optIn) => {
    const result = await callApi(`/api/challenges/${id}/wall`, { method: "POST", body: { optIn } });
    if (result.ok) applyParticipation(id, result.participation);
    return result;
  };

  const markNotificationsRead = () =>
    setServerState((prev) => (prev.me ? { ...prev, me: { ...prev.me, unread: 0 } } : prev));

  return (
    <ChallengesContext.Provider
      value={{
        challenges,
        loaded,
        // Lifetime points (leaderboards, badges) and spendable points (Shop).
        points: serverState.me?.points ?? 0,
        spendablePoints: serverState.me?.spendable ?? 0,
        unreadNotifications: serverState.me?.unread ?? 0,
        // Disputes the member was picked to judge and hasn't voted on (app/judging).
        judgingCount: serverState.me?.judging ?? 0,
        leaderboardVersion: version,
        // Video retention (app/lib/videoRetention.js), from the admin's setting.
        videoRetentionDays: serverState.videoRetentionDays,
        joinChallenge,
        leaveChallenge,
        submitResult,
        logRun,
        deleteRun,
        logTraining,
        deleteTrainingLog,
        setWallOptIn,
        refresh,
        reloadChallengeDefinitions,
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
    callApi(`/api/challenges/${challengeId}/leaderboard`).then((result) => {
      if (cancelled) return;
      setState(
        result.ok
          ? { entries: result.entries, finalized: result.finalized, payableAt: result.payableAt ?? null, loading: false, error: null }
          : { entries: [], finalized: false, payableAt: null, loading: false, error: result.error }
      );
    });
    return () => {
      cancelled = true;
    };
  }, [challengeId, enabled, user, leaderboardVersion]);

  return state;
}

// Global points leaderboard (home widget + Overall Rankings on the Challenges page): top `limit` members plus the caller's own row.
// Refetches whenever the caller's points change, so their row moves right after they earn/lose.
export function usePointsLeaderboard(limit) {
  const { user, initializing } = useAuth();
  const { points, leaderboardVersion } = useChallenges();
  const [state, setState] = useState({ entries: [], me: null, players: 0, trendSince: null, loading: true, error: null });

  useEffect(() => {
    if (initializing || !user) return;
    let cancelled = false;
    callApi(`/api/leaderboard?limit=${limit}`).then((result) => {
      if (cancelled) return;
      setState(
        result.ok
          ? {
              entries: result.entries,
              me: result.me,
              players: result.players,
              trendSince: result.trendSince,
              loading: false,
              error: null,
            }
          : { entries: [], me: null, players: 0, trendSince: null, loading: false, error: result.error }
      );
    });
    return () => {
      cancelled = true;
    };
  }, [limit, user, initializing, points, leaderboardVersion]);

  if (!initializing && !user) return { ...state, loading: false, signedOut: true };
  return { ...state, signedOut: false };
}
