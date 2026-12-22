"use client";

import { MAX_PASSES, PASS_EVERY_DAYS, versionsFor } from "@/app/lib/hundredDays";
import { requestPushPrompt } from "@/app/lib/pushClient";
import { divisionNoun } from "@/app/lib/competitionDivisions";
import { retentionRule } from "@/app/lib/videoRetention";
import { ATTEMPTS_RULE } from "@/app/lib/challengeAttempts";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useChallenges } from "@/app/lib/ChallengesContext";
import { startDayLabel } from "@/app/lib/challengeDates";
import { challengeStartLine } from "@/app/lib/kairosCopy";
import { FINISH_POINTS, PLACEMENT_BONUS } from "@/app/lib/challengePoints";
import { isCompetitiveStrength, isTrainingChallenge } from "@/app/lib/strengthChallenges";
import { formatAmount, goalSport, goalWords, sameSlotChallengeIds } from "@/app/lib/runningGoals";
import CategoryIcon, { CheckIcon } from "@/app/components/CategoryIcon";
import { customJoinRules } from "@/app/lib/customChallenges";

// The join screen every Join button opens (challenge cards, challenge pages, the "compete while you
// train" suggestion): the challenge, its dates and short rules, then "I agree, let's go", which is
// the only thing that actually joins. The server saves that they agreed
// (app/api/challenges/[id]/participation).

const bonusLine = `${PLACEMENT_BONUS[1]} / ${PLACEMENT_BONUS[2]} / ${PLACEMENT_BONUS[3]}`;

// Short rules: how to log, the goal, the top-3 bonuses.
export function joinRules(challenge, { retentionDays } = {}) {
  const rules = baseJoinRules(challenge);
  // Every challenge with result videos: when they're deleted (app/lib/videoRetention.js).
  // Competitive (video) challenges: any number of attempts, best counts (challengeAttempts.js).
  return isCompetitiveStrength(challenge) ? [...rules, ATTEMPTS_RULE, retentionRule(retentionDays)] : rules;
}

function baseJoinRules(challenge) {
  if (challenge.custom) return customJoinRules(challenge);
  if (challenge.kind === "running-goal") {
    return [
      challenge.sport && challenge.sport !== "run"
        ? `Log each session with its ${goalWords(challenge.sport).amountWord} and a photo of the machine's monitor. Two-a-days count.`
        : "Log each run with its miles and a photo of your watch or running app. Two-a-days count.",
      `Goal: reach ${formatAmount(challenge.sport, challenge.goalAmount)} by ${challenge.endDate}. That's finishing, and it earns ${FINISH_POINTS} points.`,
      `Top 3 who reach the goal earn ${bonusLine} bonus points when it ends.`,
      `One ${challenge.period} ${goalSport(challenge)?.name || "Run"} challenge at a time. You can switch tiers until it starts.`,
    ];
  }
  if (challenge.hyroxTest) {
    return [
      `Submit your ${challenge.lowerIsBetter ? "time" : "meters"} with a photo of the final monitor screen and a ${challenge.videoMinSeconds}–${challenge.videoMaxSeconds} second video showing your one-time code.`,
      `Goal: ${challenge.goal.toLowerCase()}. Submitting is finishing, and it earns ${FINISH_POINTS} points.`,
      `Top 3 overall earn ${bonusLine} bonus points when it ends, once an admin approves their video.`,
      "Take as many different tests as you like.",
    ];
  }
  if (challenge.wallBallTest) {
    return [
      "Pick your division below. Each has its own ball, target and leaderboard; you can switch until your first result.",
      `Film the ball's weight label, then the full set, then your one-time code (at most ${challenge.videoMaxSeconds} seconds), and submit your rep count.`,
      `Goal: ${challenge.goal.toLowerCase()}. Submitting your video is finishing, and it earns ${FINISH_POINTS} points.`,
      `Top 3${challenge.awardsByCompetitionDivision ? " in each division" : " overall"} earn ${bonusLine} bonus points when it ends, once an admin approves their video.`,
    ];
  }
  if (challenge.dekaTest && challenge.equipment) {
    const split = Boolean(challenge.competitionDivisions);
    return [
      ...(split ? ["Pick step-overs or jump-overs below. Each has its own leaderboard; you can switch until your first result."] : []),
      `Read the movement standard, then film ${challenge.equipment.inVideo}, the full set, and your one-time code (at most ${challenge.videoMaxSeconds} seconds), and submit your rep count.`,
      ...(challenge.dekaTest.movement === "box-overs" && !split ? ["Step-overs and jump-overs both count, and rank together."] : []),
      `Goal: ${challenge.goal.toLowerCase()}. Submitting your video is finishing, and it earns ${FINISH_POINTS} points.`,
      `Top 3${split ? " of each style" : " overall"} earn ${bonusLine} bonus points when it ends, once an admin approves their video.`,
    ];
  }
  if (challenge.maxRepTest) {
    return [
      `Read the movement standard, then film the full set and your one-time code at the end (at most ${challenge.videoMaxSeconds} seconds), and submit your rep count.`,
      `Goal: ${challenge.goal.toLowerCase()}. Submitting your video is finishing, and it earns ${FINISH_POINTS} points.`,
      `Top 3 overall earn ${bonusLine} bonus points when it ends, once an admin approves their video.`,
    ];
  }
  if (challenge.dekaTest) {
    return [
      `Read the movement standard, then film the full burst (at most ${challenge.videoMaxSeconds} seconds) showing or saying your one-time code, and submit your rep count.`,
      `Goal: ${challenge.goal.toLowerCase()}. Submitting your video is finishing, and it earns ${FINISH_POINTS} points.`,
      `Top 3 overall earn ${bonusLine} bonus points when it ends, once an admin approves their video.`,
    ];
  }
  if (isCompetitiveStrength(challenge)) {
    return [
      `Film one set and submit your count with the video.`,
      `Goal: ${challenge.goal.toLowerCase()}. Submitting your video is finishing, and it earns ${FINISH_POINTS} points.`,
      `Top 3 earn ${bonusLine} bonus points when it ends, once an admin approves their video.`,
    ];
  }
  if (challenge.hundredDays && challenge.exercise === "miles") {
    return [
      "Your 100 days start today. Log each run; several runs in a day add up toward your daily miles.",
      "Log once: every run counts here and toward the running mileage challenges you've joined.",
      `Earn a rest pass for every ${PASS_EVERY_DAYS} days you complete (up to ${MAX_PASSES}). A missed day uses one automatically; with none left, your streak goes back to Day 1.`,
      "Photo optional. Badges at Day 7, 30, 50 and 100, no points or ranking.",
    ];
  }
  if (challenge.hundredDays) {
    return [
      `Your 100 days start today. Log your ${challenge.exercise || "reps"} through the day; they add up toward your daily goal.`,
      `Earn a rest pass for every ${PASS_EVERY_DAYS} days you complete (up to ${MAX_PASSES}). A missed day uses one automatically; with none left, your streak goes back to Day 1.`,
      "No proof needed. Until the day's goal is done, you'll get a reminder when you open the app.",
      "Personal challenge: badges at Day 7, 30, 50 and 100, no points or ranking.",
    ];
  }
  if (isTrainingChallenge(challenge)) {
    return [
      "Log your number with a photo each time you do it.",
      `Goal: ${challenge.goal}.`,
      "Personal challenge: earn a badge, no points.",
    ];
  }
  return [
    "Submit your result with a photo that shows it.",
    `Goal: ${challenge.goal}. Submitting is finishing, and it earns ${FINISH_POINTS} points.`,
    `Top 3 earn ${bonusLine} bonus points when it ends.`,
  ];
}

const datesOf = (c) => c.dateRange || `${c.startDate} – ${c.endDate}`;

// `source`: where the join came from, for analytics (e.g. a program's suggestion).
export default function JoinWelcomeSheet({ challenge, source = null, onClose, onJoined }) {
  const router = useRouter();
  const { joinChallenge, challenges, videoRetentionDays } = useChallenges();
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState(null);
  // One tier per activity per period (runningGoals.js): already in another tier of this sport's
  // week/month? Known here from the member's challenges, or from the server's answer.
  const [serverConflict, setServerConflict] = useState(null);
  // Code-only custom challenges (Admin > Challenges): the join code, checked by the server.
  const [code, setCode] = useState("");
  // Challenges with competition divisions (HYROX Wall Balls: Open / Pro): picked here.
  const divisions = challenge.competitionDivisions || null;
  const [competitionDivision, setCompetitionDivision] = useState(null);
  // The 100-day challenges (app/lib/hundredDays.js): the version (Standard, Scaled, …), picked here.
  const [version, setVersion] = useState(null);
  const needsCode = Boolean(challenge.custom && challenge.joinRequiresCode);
  const siblingIds = sameSlotChallengeIds(challenge);
  const sibling = challenges.find((c) => siblingIds.includes(c.id) && c.joined);
  const conflict =
    serverConflict ||
    (sibling ? { challengeId: sibling.id, title: sibling.title, canSwitch: Boolean(sibling.upcoming) && !sibling.disqualified && !(sibling.myResult?.runs?.length > 0) } : null);

  const switchTiers = async () => {
    setJoining(true);
    setError(null);
    const result = await joinChallenge(challenge.id, source, conflict.challengeId, code);
    if (result.needsLogin) return router.push("/login");
    setJoining(false);
    if (!result.ok) {
      if (result.tierConflict) setServerConflict(result.tierConflict);
      return setError(result.error);
    }
    onJoined?.(result);
  };
  const training = isTrainingChallenge(challenge) || Boolean(challenge.custom && !challenge.pointsEnabled);
  const slotWords = challenge.custom ? "goal level of this challenge" : `${challenge.period} challenge per activity`;
  const day = challenge.upcoming ? startDayLabel(challenge) : "today";

  const agree = async () => {
    setJoining(true);
    setError(null);
    const result = await joinChallenge(challenge.id, source, null, code, { competitionDivision, version });
    if (result.needsLogin) return router.push("/login");
    setJoining(false);
    if (!result.ok) {
      if (result.tierConflict) return setServerConflict(result.tierConflict);
      return setError(result.error);
    }
    // Daily challenges: offer push reminders on this device (PushPrompt.js).
    if (challenge.hundredDays) requestPushPrompt();
    onJoined?.(result);
  };

  if (conflict) {
    return (
      <div
        className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 sm:items-center"
        role="dialog"
        aria-modal="true"
        aria-labelledby="join-switch-title"
        onClick={onClose}
      >
        <div className="w-full max-w-sm rounded-2xl border border-border-subtle bg-surface p-5" onClick={(e) => e.stopPropagation()}>
          <h3 id="join-switch-title" className="text-base font-bold text-foreground">
            {conflict.canSwitch ? `You're already in the ${conflict.title}. Switch to this one instead?` : `You're already in the ${conflict.title}`}
          </h3>
          <p className="mt-2 text-sm text-muted">
            {conflict.canSwitch
              ? `You can be in one ${slotWords}. Switching moves you to the ${challenge.title}, with any pending points. You can switch until it starts.`
              : `You can be in one ${slotWords}, and it can't be switched once it starts.`}
          </p>
          {error && <p className="mt-3 text-center text-meta text-rival-red">{error}</p>}
          {conflict.canSwitch && (
            <button autoFocus onClick={switchTiers} disabled={joining} className="btn btn-primary mt-4 w-full">
              {joining ? "Switching…" : `Switch to ${challenge.title}`}
            </button>
          )}
          <button onClick={onClose} className="btn btn-secondary mt-2 w-full">
            {conflict.canSwitch ? `Keep ${conflict.title}` : "OK"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="join-welcome-title"
      onClick={onClose}
    >
      <div
        className="max-h-[90vh] w-full max-w-sm overflow-y-auto rounded-2xl border border-border-subtle bg-surface p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <span className="inline-flex items-center gap-1.5 rounded-full bg-rival-red/10 px-3 py-1 text-meta font-semibold text-rival-red">
          <CategoryIcon category={challenge.category} size={14} />
          {challenge.category}
        </span>
        <p className="mt-3 text-label uppercase text-muted-2">Welcome to</p>
        <h3 id="join-welcome-title" className="text-heading text-foreground">
          {challenge.title}
        </h3>
        <p className="mt-1 text-meta text-muted">{datesOf(challenge)}</p>

        <ul className="mt-4 space-y-2.5">
          {joinRules(challenge, { retentionDays: videoRetentionDays }).map((rule) => (
            <li key={rule} className="flex gap-2 text-body text-foreground-secondary">
              <CheckIcon size={14} className="mt-1 shrink-0 text-rival-red" />
              <span>{rule}</span>
            </li>
          ))}
        </ul>

        <p className="mt-4 rounded-xl bg-surface-raised px-3 py-2.5 text-meta text-foreground-secondary">
          {training
            ? "You can leave anytime."
            : "You can leave anytime, but points are only kept if you finish the challenge."}
        </p>

        {divisions && (
          <fieldset className="mt-4" data-testid="division-picker">
            <legend className="text-xs font-medium text-muted capitalize">Your {divisionNoun(challenge)}</legend>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {divisions.map((d) => {
                const std = challenge.divisionStandards?.[d.key] || {};
                const on = competitionDivision === d.key;
                return (
                  <label
                    key={d.key}
                    className={`cursor-pointer rounded-xl border p-3 text-left ${on ? "border-rival-red bg-rival-red/10" : "border-border-subtle bg-surface-raised"}`}
                  >
                    <input type="radio" name="competition-division" value={d.key} checked={on} onChange={() => setCompetitionDivision(d.key)} className="sr-only" />
                    <span className="block text-sm font-bold text-foreground">{d.label}</span>
                    {challenge.divisionStandards && (
                      <>
                        <span className="mt-1 block text-[11px] text-muted">
                          Ball {std.weightMen || "TBA"} / {std.weightWomen || "TBA"}
                        </span>
                        <span className="block text-[11px] text-muted">
                          Target {std.targetMen || "TBA"} / {std.targetWomen || "TBA"}
                        </span>
                      </>
                    )}
                  </label>
                );
              })}
            </div>
            {challenge.divisionStandards && <p className="mt-1 text-[11px] text-muted-3">Men / women.</p>}
          </fieldset>
        )}

        {challenge.hundredDays && (
          <>
            <fieldset className="mt-4" data-testid="version-picker">
              <legend className="text-xs font-medium text-muted">Your version</legend>
              <div className="mt-2 space-y-2">
                {versionsFor(challenge).map((v) => {
                  const on = version === v.key;
                  return (
                    <label
                      key={v.key}
                      className={`flex cursor-pointer items-center justify-between gap-3 rounded-xl border p-3 ${on ? "border-rival-red bg-rival-red/10" : "border-border-subtle bg-surface-raised"}`}
                    >
                      <input type="radio" name="hundred-days-version" value={v.key} checked={on} onChange={() => setVersion(v.key)} className="sr-only" />
                      <span className="text-sm font-bold text-foreground">{v.label}</span>
                      <span className="text-right text-[11px] text-muted">{v.detail}</span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
            <p className="mt-3 flex gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-meta text-amber-300" data-testid="safety-tip">
              <span aria-hidden>⚠️</span>
              <span>{challenge.safetyTip}</span>
            </p>
          </>
        )}

        {needsCode && (
          <div className="mt-4">
            <label htmlFor="join-code" className="text-xs font-medium text-muted">
              Join code
            </label>
            <input
              id="join-code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              autoCapitalize="characters"
              autoComplete="off"
              placeholder="Enter the code you were given"
              className="mt-1.5 w-full rounded-xl border border-border-subtle bg-background px-3 py-2.5 text-sm uppercase tracking-wider text-foreground placeholder:normal-case placeholder:tracking-normal placeholder:text-muted-3 focus:border-rival-red focus:outline-none"
            />
            <p className="mt-1 text-meta text-muted-2">This challenge is open to members with a code. Already used yours? Leave it blank.</p>
          </div>
        )}

        {error && <p className="mt-3 text-center text-meta text-rival-red">{error}</p>}

        <button autoFocus={!needsCode} onClick={agree} disabled={joining} className="btn btn-primary mt-4 w-full">
          {joining ? "Joining…" : "I agree, let's go"}
        </button>
        <button onClick={onClose} className="btn btn-secondary mt-2 w-full">
          Not yet
        </button>

        {day && <p className="mt-4 text-center text-meta font-semibold text-muted-2">{challengeStartLine(day)}</p>}
      </div>
    </div>
  );
}
