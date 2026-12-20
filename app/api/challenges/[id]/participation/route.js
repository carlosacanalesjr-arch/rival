import { getVerifiedUser, getUserSupabase } from "@/app/lib/server/auth";
import { divisionNoun } from "@/app/lib/competitionDivisions";
import {
  getChallenge,
  getParticipant,
  saveParticipant,
  deleteParticipantRecord,
  participantKey,
  removeParticipant,
  clearOpenFlags,
  publicParticipation,
  FINISH_POINTS_MODEL,
  NO_POINTS_MODEL,
  getAllParticipants,
} from "@/app/lib/server/challengeStore";
import { JOIN_AGREEMENT_VERSION } from "@/app/lib/challengePoints";
import { isChallengeEnded } from "@/app/lib/challengeDates";
import { goalSport, isRunningGoalJoinClosed, isRunningGoalJoinable, sameSlotChallengeIds } from "@/app/lib/runningGoals";
import { getRedis, PARTICIPANTS_KEY } from "@/app/lib/kv";
import { withLock, withUserLock, lockedResponse } from "@/app/lib/server/locks";
import { canOpenChallenge } from "@/app/lib/challengeCategories";
import { isTrainingChallenge, VIDEO_BUCKET } from "@/app/lib/strengthChallenges";
import { VERSIONS, isHundredDays, rollingStartFor, versionFor } from "@/app/lib/hundredDays";
import { isMissingColumnError } from "@/app/lib/notificationPrefs";
import { linkedProgram, recordSuggestionEvent } from "@/app/lib/server/programChallengeStore";
import { linkedChallengeCategory } from "@/app/lib/programChallenges";
import { queuePendingPoints } from "@/app/lib/server/pointsCelebrations";
import { loadChallengeDefinitions } from "@/app/lib/server/customChallengeStore";
import { divisionFor, readProfileDivision } from "@/app/lib/server/divisionStore";
import { challengeYear } from "@/app/lib/leaderboardDivisions";

export const dynamic = "force-dynamic";

const participantPointsZero = () => ({ join: 0, submit: 0, finish: 0, placement: 0 });

const clean = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");

// "That table doesn't exist" (the migration hasn't been run yet).
const isMissingTable = (error) => ["PGRST205", "42P01"].includes(error?.code);

// Saves the agreement in challenge_join_agreements, as the member (row-level security: own rows
// only). Best effort: before the migration is run, or if it fails, the join still goes through and
// the agreement is still on the participant record.
// `source`: { type: "program_suggestion", programId } when they joined from a program's
// suggestion (its columns come with 20261221000000_challenge_analytics.sql; before that it's
// saved without them).
async function saveJoinAgreement(request, userId, challengeId, agreedAt, source = null) {
  try {
    const table = getUserSupabase(request).from("challenge_join_agreements");
    const row = { user_id: userId, challenge_id: challengeId, version: JOIN_AGREEMENT_VERSION, agreed_at: agreedAt };
    let { error } = await table.insert(source ? { ...row, source: source.type, program_id: source.programId } : row);
    if (source && isMissingColumnError(error)) ({ error } = await table.insert(row));
    if (error && !isMissingTable(error)) console.error("Couldn't save a challenge join agreement", error);
  } catch (err) {
    console.error("Couldn't save a challenge join agreement", err);
  }
}

// Custom challenges that only members with a code can join (Admin > Challenges): has this member
// already used a code for it, or does `code` work now? Codes are the same access codes as Admin >
// Codes (kind "challenge_access"); the database checks and counts them. Returns null when they may
// join, or { error, status }.
async function checkJoinCode(request, challenge, code) {
  const supabase = getUserSupabase(request);
  try {
    const { data: has, error } = await supabase.rpc("has_challenge_access", { p_challenge: challenge.customId });
    if (error) {
      if (["PGRST202", "42883", "PGRST205", "42P01"].includes(error.code)) {
        return { error: "Join codes aren't set up yet. Try again later.", status: 503 };
      }
      throw error;
    }
    if (has) return null;
    const text = typeof code === "string" ? code.trim() : "";
    if (!text) return { error: "This challenge needs a join code.", status: 403, needsCode: true };
    const { data: result, error: redeemError } = await supabase.rpc("redeem_challenge_code", {
      p_code: text,
      p_challenge: challenge.customId,
    });
    if (redeemError) throw redeemError;
    if (result?.ok) return null;
    const reasons = {
      invalid: "That code isn't valid. Check the spelling and try again.",
      wrong_challenge: "That code is for a different challenge.",
      wrong_kind: "That code isn't a join code for this challenge.",
      inactive: "That code is no longer active.",
      not_yet: "That code isn't active yet.",
      expired: "That code has expired.",
      used_up: "That code has already been used.",
      already_used: "You've already used this code.",
      rate_limited: "Too many tries. Wait 15 minutes and try again.",
    };
    return { error: reasons[result?.reason] || "That code didn't work.", status: 403, needsCode: true };
  } catch (err) {
    console.error("Couldn't check a challenge join code", err);
    return { error: "Couldn't check your code. Try again.", status: 502 };
  }
}

// Join: { agreed: true, name, initials, switchFrom?, code? }.
// One tier per activity per period (runningGoals.js): if the member is already in another tier of
// the same sport's week/month, joining is refused with `tierConflict` ({ challengeId, title,
// canSwitch }), and the app asks "Switch to this one instead?". Sending `switchFrom` with that
// challenge's id moves them: allowed only before it starts and with nothing logged; their record
// (and any points on it) moves to this challenge. Checked here under the member's lock, so a
// double tap or a second device can't get them into two tiers. The member must have agreed on the join screen
// (JoinWelcomeSheet.js: "I agree, let's go"); that's saved on the record and, once the
// 20261219000000_challenge_join_agreements.sql migration is run, in the database too.
// No points now: under the finish rule (challengePoints.js) they're pending until the member
// finishes. Strength training challenges have no points at all. Idempotent — joining again while
// already in returns the existing record.
export async function POST(request, { params }) {
  await loadChallengeDefinitions();
  const caller = await getVerifiedUser(request);
  if (!caller) return Response.json({ error: "Sign in to join challenges" }, { status: 401 });

  const challenge = getChallenge((await params).id);
  if (!challenge) return Response.json({ error: "Challenge not found" }, { status: 404 });
  // Categories that haven't launched (challengeCategories.js): trainer/admin accounts only.
  if (!canOpenChallenge(challenge, caller.isAdmin)) {
    return Response.json({ error: `${challenge.category} challenges are coming soon.` }, { status: 403 });
  }

  const body = (await request.json().catch(() => null)) || {};
  if (body.agreed !== true) {
    return Response.json({ error: "Agree to the challenge rules to join." }, { status: 400 });
  }
  // Paused by an admin (Admin > Challenges): no new members until it's resumed.
  if ((challenge.paused || challenge.hidden) && !(await getParticipant(challenge.id, caller.userId))) {
    const error = challenge.hidden ? "This challenge isn't open to join." : "This challenge is paused. Try again later.";
    return Response.json({ error }, { status: 409 });
  }
  // Custom challenges: joining closes at the join deadline (by default, when it starts).
  if (challenge.custom && Date.now() >= challenge.joinClosesAt && !(await getParticipant(challenge.id, caller.userId))) {
    return Response.json({ error: "Joining for this challenge has closed." }, { status: 409 });
  }
  if (challenge.custom && challenge.joinRequiresCode && !(await getParticipant(challenge.id, caller.userId))) {
    const problem = await checkJoinCode(request, challenge, body.code);
    if (problem) return Response.json({ error: problem.error, needsCode: Boolean(problem.needsCode) }, { status: problem.status });
  }
  // Joined from a program's "Want to compete while you train?" suggestion (analytics). Only kept
  // when that program really links to this challenge's category.
  const program = body.source?.type === "program_suggestion" ? linkedProgram(body.source.programId) : null;
  // Leaderboard division (display only; app/lib/leaderboardDivisions.js), refreshed on every
  // submission and Settings save.
  const division = divisionFor(await readProfileDivision(getUserSupabase(request), caller.userId), challengeYear(challenge));
  const source =
    program && linkedChallengeCategory(program.category) === challenge.category
      ? { type: "program_suggestion", programId: program.id }
      : null;

  // Under the user's lock so a double-tapped Join can't create two records / award two points.
  // Custom challenges with a member limit also take the challenge's join lock (lock order: join →
  // user), so two people can't both take the last place.
  const joinLocked = (fn) =>
    challenge.custom && challenge.maxParticipants ? withLock(`join:${challenge.customId}`, fn, { ttlMs: 15_000, waitMs: 5_000 }) : fn();
  return lockedResponse(() =>
    joinLocked(() => withUserLock(caller.userId, async () => {
      const existing = await getParticipant(challenge.id, caller.userId);
      if (existing?.disqualified) {
        return Response.json({ error: "Your result for this challenge was removed after review." }, { status: 409 });
      }
      // Competition divisions (HYROX Wall Balls: Open / Pro, app/lib/hyroxWallBalls.js): picked
      // when joining, and can be switched until the first result is in.
      const divisionKeys = (challenge.competitionDivisions || []).map((d) => d.key);
      const pickedDivision = divisionKeys.includes(body.competitionDivision) ? body.competitionDivision : null;
      // The 100-day challenge (app/lib/hundredDays.js): a version picked when joining, which can
      // be changed until the first set is logged.
      const hundred = isHundredDays(challenge);
      const pickedVersion = hundred && versionFor(body.version) ? body.version : null;
      if (existing && hundred && pickedVersion && pickedVersion !== existing.version) {
        if (existing.logs?.length || Object.keys(existing.dayTotals || {}).length) {
          return Response.json({ error: "You can't change your version after logging a set." }, { status: 409 });
        }
        const updated = { ...existing, version: pickedVersion };
        await saveParticipant(updated);
        return Response.json({ participation: publicParticipation(updated) });
      }
      if (existing) {
        if (pickedDivision && pickedDivision !== existing.competitionDivision) {
          if (existing.score != null) {
            return Response.json({ error: "You can't change your division after submitting a result." }, { status: 409 });
          }
          const updated = { ...existing, competitionDivision: pickedDivision };
          await saveParticipant(updated);
          return Response.json({ participation: publicParticipation(updated) });
        }
        return Response.json({ participation: publicParticipation(existing) });
      }
      if (hundred && !pickedVersion) {
        return Response.json({ error: `Pick your version: ${VERSIONS.map((v) => v.label).join(", ")}.`, needsVersion: true }, { status: 400 });
      }
      if (divisionKeys.length && !pickedDivision) {
        const names = (challenge.competitionDivisions || []).map((d) => d.label).join(" or ");
        return Response.json({ error: `Pick your ${divisionNoun(challenge)}: ${names}.`, needsDivision: true }, { status: 400 });
      }
      if (challenge.custom && challenge.maxParticipants) {
        const tierIds = new Set(challenge.tierIds || [challenge.id]);
        const taken = (await getAllParticipants()).filter(
          (p) => tierIds.has(p.challengeId) && !p.disqualified && !(p.userId === caller.userId && p.challengeId === body.switchFrom)
        ).length;
        if (taken >= challenge.maxParticipants) {
          return Response.json({ error: "This challenge is full." }, { status: 409 });
        }
      }
      if (challenge.kind === "running-goal") {
        // Running goals: joinable until they start (Monday / the 1st, 12:00 AM Central), and
        // from then on the next week's / month's challenge is the one to join.
        if (!isRunningGoalJoinable(challenge)) {
          const closed = isRunningGoalJoinClosed(challenge);
          if (challenge.custom) return Response.json({ error: "Joining for this challenge has closed." }, { status: 409 });
          const next = challenge.period === "weekly" ? "next week's" : "next month's";
          return Response.json(
            { error: closed ? `Joining closed when this challenge started. Join ${next} challenge instead.` : "This challenge isn't open to join yet." },
            { status: 409 },
          );
        }
      } else if (isChallengeEnded(challenge)) {
        // Every other challenge: joinable any time before it ends, including before it starts
        // (results and logs open on the start day).
        return Response.json({ error: "This challenge has ended." }, { status: 409 });
      }

      // One tier per sport per week/month.
      let switchingFrom = null;
      const siblingIds = sameSlotChallengeIds(challenge);
      if (siblingIds.length) {
        const records = await getRedis().hmget(PARTICIPANTS_KEY, ...siblingIds.map((id) => participantKey(id, caller.userId)));
        const other = siblingIds.map((id) => records?.[participantKey(id, caller.userId)]).find(Boolean) || null;
        if (other) {
          const otherChallenge = getChallenge(other.challengeId);
          const started = !otherChallenge || Date.now() >= otherChallenge.startsAt;
          const canSwitch = !started && !other.disqualified && !(other.runs?.length > 0);
          if (body.switchFrom === other.challengeId && canSwitch) {
            switchingFrom = other;
          } else {
            const sport = goalSport(challenge);
            const title = otherChallenge?.title || "another tier";
            const rule = challenge.custom
              ? "You can be in one tier of this challenge, and it can't be switched once it starts."
              : `You can be in one ${challenge.period} ${sport?.name || ""} challenge at a time, and it can't be switched once it starts.`;
            return Response.json(
              {
                error: canSwitch
                  ? `You're already in the ${title}. Switch to this one instead?`
                  : `You're already in the ${title}. ${rule}`,
                tierConflict: { challengeId: other.challengeId, title, canSwitch },
              },
              { status: 409 },
            );
          }
        }
      }

      const agreedAt = new Date().toISOString();
      const participant = {
        challengeId: challenge.id,
        userId: caller.userId,
        email: caller.email,
        name: clean(body.name, 60) || "Athlete",
        initials: clean(body.initials, 3).toUpperCase() || "?",
        joinedAt: new Date().toISOString(),
        score: null,
        division,
        ...(pickedDivision ? { competitionDivision: pickedDivision } : {}),
        // Each member's 100 days start the day they join (Central).
        ...(hundred ? { version: pickedVersion, rollingStart: rollingStartFor(), logs: [] } : {}),
        points: { join: 0, submit: 0, finish: 0, placement: 0 },
        ...(isTrainingChallenge(challenge)
          ? {}
          : { pointsModel: challenge.custom && !challenge.pointsEnabled ? NO_POINTS_MODEL : FINISH_POINTS_MODEL }),
        agreedAt,
        agreementVersion: JOIN_AGREEMENT_VERSION,
        ...(source ? { joinSource: source.type, joinProgramId: source.programId } : {}),
        // Switching tiers: keeps when they joined, where they joined from, and any points on the
        // old record (pending points are worked out from the record, so they move with it).
        ...(switchingFrom
          ? {
              joinedAt: switchingFrom.joinedAt,
              points: switchingFrom.points || participantPointsZero(),
              pointsModel: switchingFrom.pointsModel ?? FINISH_POINTS_MODEL,
              ...(switchingFrom.joinSource && !source
                ? { joinSource: switchingFrom.joinSource, joinProgramId: switchingFrom.joinProgramId }
                : {}),
              switchedFrom: switchingFrom.challengeId,
            }
          : {}),
      };
      if (switchingFrom) await deleteParticipantRecord(switchingFrom.challengeId, caller.userId);
      await saveParticipant(participant);
      await saveJoinAgreement(request, caller.userId, challenge.id, agreedAt, source);
      if (source) {
        await recordSuggestionEvent(request, caller.userId, {
          programId: source.programId,
          category: challenge.category,
          event: "joined",
          challengeId: challenge.id,
        });
      }

      const participation = publicParticipation(participant);
      // "2 pts pending" message (not when just switching tiers: same points, already shown).
      if (!switchingFrom) {
        await queuePendingPoints(caller.userId, { points: participation.pendingPoints, challenge }).catch((err) =>
          console.error("Couldn't queue the pending points message", err),
        );
      }

      return Response.json(
        {
          participation,
          ...(switchingFrom ? { switchedFrom: switchingFrom.challengeId } : {}),
        },
        { status: 201 },
      );
    })),
  );
}

// Leave: removes the participant, their result + photo, and every point earned from it.
export async function DELETE(request, { params }) {
  await loadChallengeDefinitions();
  const caller = await getVerifiedUser(request);
  if (!caller) return Response.json({ error: "Sign in first" }, { status: 401 });

  const challenge = getChallenge((await params).id);
  if (!challenge) return Response.json({ error: "Challenge not found" }, { status: 404 });

  return lockedResponse(async () => {
    const outcome = await withUserLock(caller.userId, async () => {
      const p = await getParticipant(challenge.id, caller.userId);
      if (!p) return { error: "You haven't joined this challenge", status: 404 };
      if (p.disqualified) return { error: "This result was removed after review.", status: 409 };
      // After the end date, placements are final — leaving would silently re-rank everyone.
      // (Before the start is fine: someone signed up for next week's running goal can back out.)
      if (isChallengeEnded(challenge)) return { error: "This challenge has ended.", status: 409 };
      // The 100-day challenge never ends: once finished, the record (and its badge) stays.
      if (isHundredDays(challenge) && p.completedAt) return { error: "You finished this one. Your badge stays.", status: 409 };
      const videos = [p.videoPath, ...(p.logs || []).map((l) => l.videoPath)].filter(Boolean);
      return { ...(await removeParticipant(challenge, p)), videos };
    });
    if (outcome.error) return Response.json({ error: outcome.error }, { status: outcome.status });
    // After releasing the user lock (lock order: flag → user).
    await clearOpenFlags(challenge.id, caller.userId);
    // Strength competitive (and 100-day log videos): delete their videos too (as the member; best effort).
    if (outcome.videos.length) {
      getUserSupabase(request).storage.from(VIDEO_BUCKET).remove(outcome.videos).catch(() => {});
    }
    return Response.json({ left: true, points: outcome.total });
  });
}
