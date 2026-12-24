"use client";

import GuideVideo from "@/app/components/GuideVideo";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { usePrograms } from "@/app/lib/ProgramsContext";
import {
  getActiveWeeks,
  getDaysForWeek,
  getCompletedDays,
  getCompletedExercises,
  getEnrollmentStatus,
  memberLevelKey,
} from "@/app/lib/programsData";
import { firePushNotification } from "@/app/lib/notifications";
import ImageSlot from "@/app/components/ImageSlot";
import { DayEquipment, ExerciseGroup } from "@/app/components/ExerciseBreakdown";
import { useDayContent, resolveLevelKey } from "@/app/lib/ExerciseContentContext";
import { useAuth } from "@/app/lib/AuthContext";
import { useChallenges } from "@/app/lib/ChallengesContext";
import { authFetch } from "@/app/lib/authFetch";
import { requestPointsCheck } from "@/app/lib/pointsCheck";
import { getInitials } from "@/app/lib/initials";
import { PROGRAM_COMPLETE_POINTS, PROGRAM_WEEK_POINTS } from "@/app/lib/shop/shopConfig";
import {
  isInCategoryChallenge,
  focusFirst,
  joinableInCategory,
  liveChallengeCategory,
  loggableInCategory,
} from "@/app/lib/programChallenges";
import {
  ChallengeSuggestionSheet,
  LogWorkoutPrompt,
  markSuggestionShown,
  recordProgramWorkout,
  shouldSuggest,
  useSuggestionDismissals,
} from "@/app/components/ProgramChallengeLink";
import { useCardioLog } from "@/app/lib/CardioLogContext";
import CardioConverterSheet from "@/app/components/CardioConverterSheet";
import { useCardioConversions } from "@/app/lib/CardioConversionsContext";
import { useMemberEvents, useToday } from "@/app/lib/taper/eventsStore";
import { adjustDay, adjustmentBadge, adjustmentDetail, buildSchedule, formatDate, slotKey } from "@/app/lib/taper/taperPlan";
import ProgramEvents from "@/app/components/taper/ProgramEvents";
import EventSheet from "@/app/components/taper/EventSheet";

function BackIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="m15 18-6-6 6-6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ChevronIcon({ direction, className }) {
  const d = direction === "left" ? "m15 18-6-6 6-6" : "m9 18 6-6-6-6";
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={className}>
      <path d={d} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
      <path d="m5 13 4 4L19 7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// Secondary Cardio Converter entry point (requirement 4) — small, header-only, opens the
// converter blank/lookup-only rather than pre-filled like the per-exercise Swap button does.
function SwapHeaderIcon() {
  return (
    <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M7 3 3 7l4 4M3 7h13a4 4 0 0 1 4 4v1M17 21l4-4-4-4M21 17H8a4 4 0 0 1-4-4v-1" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// `session` (event tapering): where this workout falls on the member's calendar and, in a taper,
// how it's adjusted (app/lib/taper/taperPlan.js). Only what's shown changes: the program doesn't.
function DayRow({ program, week, day, isComplete, onToggle, mediaKey, onSwapExercise, session, today }) {
  const [expanded, setExpanded] = useState(false);
  const { content: written } = useDayContent(program, week.week, day.day, day.source);
  const adjustment = !isComplete ? session?.adjustment || null : null;
  const content = adjustment ? adjustDay(written, adjustment) : written;
  const hasBreakdown = Boolean(content.warmup?.length || content.exercises?.length || content.cooldown?.length || content.guideVideoUrl);
  // Includes level so different levels of the same leveled program never share an
  // image/video for the "same" week/day/exercise position once they have distinct content.
  const exerciseKeyPrefix = `${program.id}:${resolveLevelKey(program)}:${week.week}:${day.day}`;
  const imageKeyPrefix = `${program.id}:${memberLevelKey(program)}:${week.week}:${day.day}`;
  const { toggleExerciseComplete } = usePrograms();
  const completedExercises = getCompletedExercises(program, week.week, day.day);
  const toggleExercise = (key) => toggleExerciseComplete(program.id, week.week, day.day, key);

  // Wraps a bare {item, index, cardioName, parsedAmount} swap request (from ExerciseGroup)
  // with this exact day's identity, so TrainingFlow's handler and the Cardio Converter's
  // logged entry both know which program/week/day/section it came from.
  const makeOnSwap = (sectionTitle) => (payload) =>
    onSwapExercise({ ...payload, programId: program.id, week: week.week, day: day.day, section: sectionTitle });

  return (
    <div
      className={`overflow-hidden rounded-xl border transition ${
        isComplete ? "border-emerald-500/40 bg-emerald-500/10" : "border-border-subtle bg-surface"
      }`}
    >
      <div
        role="button"
        tabIndex={0}
        onClick={onToggle}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onToggle();
          }
        }}
        aria-pressed={isComplete}
        className="flex w-full cursor-pointer items-center gap-3 p-3 text-left"
      >
        <span
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-extrabold transition ${
            isComplete ? "bg-emerald-500 text-black" : "border border-border-subtle text-muted"
          }`}
        >
          {isComplete ? <CheckIcon /> : day.day}
        </span>
        {/* stopPropagation so uploading/replacing/removing the thumbnail doesn't also toggle day-complete */}
        <div onClick={(e) => e.stopPropagation()} className="shrink-0">
          <ImageSlot
            mediaKey={mediaKey}
            alt={day.label}
            compact
            showLabel={false}
            className="h-10 w-10 rounded-lg"
          />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-foreground">
            {content.label ?? day.label}
            {!isComplete && session?.date && today && (
              <span className="ml-1.5 text-[11px] font-semibold text-muted-2">{session.date === today ? "Today" : formatDate(session.date, { today })}</span>
            )}
          </p>
          {adjustment && (
            <p className="mt-0.5 inline-block rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-400" data-testid="taper-badge">
              {adjustmentBadge(adjustment, today)}
            </p>
          )}
          {content.exercises?.length > 0 ? (
            <p className="mt-0.5 truncate text-xs text-muted-2">
              {content.exercises.map((e) => e.name).join(" · ")}
            </p>
          ) : (
            <p className="mt-0.5 text-xs text-muted-2">{isComplete ? "Complete" : "Pending"}</p>
          )}
        </div>
        {isComplete && (
          <span className="shrink-0 text-[11px] font-bold text-emerald-400">Done</span>
        )}
        {hasBreakdown && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setExpanded((prev) => !prev);
            }}
            aria-label={expanded ? "Hide exercise details" : "Show exercise details"}
            aria-expanded={expanded}
            className="shrink-0 p-1 text-muted transition hover:text-foreground"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              className={`transition-transform duration-200 ${expanded ? "rotate-180" : ""}`}
            >
              <path d="m6 9 6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        )}
      </div>
      {hasBreakdown && expanded && (
        <div className="space-y-2 border-t border-border-subtle p-3">
          {adjustment && <p className="text-[11px] font-semibold text-amber-400">{adjustmentDetail(adjustment)}</p>}
          <GuideVideo url={content.guideVideoUrl} className="pb-1" />
          <DayEquipment equipment={content.equipment} />
          {[
            ["Warm-Up", content.warmup],
            ["Exercises", content.exercises],
            ["Cooldown", content.cooldown],
          ].map(([title, items]) => (
            <ExerciseGroup
              key={title}
              title={title}
              items={items}
              keyPrefix={exerciseKeyPrefix}
              imageKeyPrefix={imageKeyPrefix}
              completed={completedExercises}
              onToggle={toggleExercise}
              onSwap={onSwapExercise ? makeOnSwap(title) : undefined}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function WeekPanel({ program, week, onDayToggle, onSwapExercise, schedule, today }) {
  const days = getDaysForWeek(program, week);
  const completed = getCompletedDays(program, week.week);
  // Images follow the member's own level (and agency focus), falling back to shared images.
  const levelKey = memberLevelKey(program);
  return (
    <div className="w-full shrink-0 snap-center px-4">
      <div className="relative mt-2 flex min-h-44 flex-col justify-end overflow-hidden rounded-2xl">
        <div className="absolute inset-0">
          <ImageSlot
            mediaKey={`week-bg:${program.id}:${levelKey}:${week.week}`}
            alt={`Week ${week.week} background`}
            label="Add image"
            cornerControlsOnly
            className="h-full w-full"
          />
        </div>
        <div
          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black via-black/55 to-transparent"
          aria-hidden
        />
        <div className="relative z-10 p-4">
          <p className="text-xs font-bold text-white/80">
            Week {week.week} of {program.duration}
          </p>
          <h2 className="mt-1 text-xl font-extrabold text-foreground">{week.title}</h2>
          <p className="mt-1 text-sm text-white/80">{week.focus}</p>
        </div>
      </div>
      <div className="mt-4 space-y-2 pb-10">
        {days.map((day) => (
          <DayRow
            key={day.day}
            program={program}
            week={week}
            day={day}
            isComplete={completed.includes(day.day)}
            onToggle={() => onDayToggle(week, day, days.length)}
            mediaKey={`day-thumb:${program.id}:${levelKey}:${week.week}:${day.day}`}
            onSwapExercise={onSwapExercise}
            session={schedule?.bySlot.get(slotKey(week.week, day.day))}
            today={today}
          />
        ))}
      </div>
    </div>
  );
}

export default function TrainingFlow({ id, justStarted = false }) {
  const router = useRouter();
  const { programs, toggleDayComplete } = usePrograms();
  const { user } = useAuth();
  const { refresh: refreshPoints, challenges, loaded: challengesLoaded } = useChallenges();
  const program = programs.find((p) => p.id === id);
  const { logSubstitution } = useCardioLog();

  // Programs ↔ challenges (app/lib/programChallenges.js): the challenge category this program
  // feeds, when both are live for this member.
  const challengeCategory = user && program ? liveChallengeCategory(program, user.isTrainer) : null;
  const suggestionState = useSuggestionDismissals(Boolean(challengeCategory));
  // The suggestion was closed on this visit; the challenges the after-check-off prompt offers.
  const [suggestionClosed, setSuggestionClosed] = useState(false);
  const [logPrompt, setLogPrompt] = useState(null);
  // Decided once per visit (when everything it needs has loaded), so it doesn't flicker away.
  const [suggestionDecided, setSuggestionDecided] = useState(null); // null | true | false
  // `?started=1` is dropped from the URL right away, so remember it for this visit.
  const [startedOnArrival] = useState(justStarted);

  const scrollRef = useRef(null);
  const hasScrolledOnce = useRef(false);
  const toastTimer = useRef(null);
  const [viewedWeek, setViewedWeek] = useState(program?.currentWeek ?? null);
  const [toast, setToast] = useState(null);
  // null = closed. { blank: true } = opened from the header ⇄ icon, lookup-only. Otherwise a
  // per-exercise Swap request: { programId, week, day, section, item, index, cardioName,
  // parsedAmount } — see makeOnSwap in DayRow above.
  const [converterRequest, setConverterRequest] = useState(null);
  // The converter (header icon and Swap buttons) only shows once its table exists and has rows
  // (20261222000000_cardio_converter.sql).
  const { available: converterAvailable } = useCardioConversions();
  // Event tapering: the member's events and today's date (null while rendering on the server).
  const { events: memberEvents, allRules } = useMemberEvents();
  const today = useToday();
  // null = closed; { initial } = the add/edit event sheet.
  const [eventSheet, setEventSheet] = useState(null);

  const weeks = program ? getActiveWeeks(program) : [];
  const status = program ? getEnrollmentStatus(program) : "not-enrolled";
  const schedule = program && today && status === "enrolled" ? buildSchedule({ program, events: memberEvents, allRules, today }) : null;

  // Scroll to the athlete's current pending week whenever it changes — on first mount
  // (auto, no animation) and again whenever completing a week auto-advances it (smooth, so
  // the jump to the next week reads as a deliberate transition, not a page glitch).
  useEffect(() => {
    if (!program || weeks.length === 0 || !scrollRef.current) return;
    const index = weeks.findIndex((w) => w.week === program.currentWeek);
    const target = index === -1 ? 0 : index;
    const child = scrollRef.current.children[target];
    if (!child) return;
    child.scrollIntoView({ behavior: hasScrolledOnce.current ? "smooth" : "auto", inline: "center", block: "nearest" });
    hasScrolledOnce.current = true;
    setViewedWeek(weeks[target]?.week ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [program?.currentWeek, program?.id]);

  useEffect(() => {
    return () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, []);

  // Drop `?started=1` once read, so a refresh doesn't count as starting again.
  useEffect(() => {
    if (justStarted) router.replace(`/programs/${id}/train`, { scroll: false });
  }, [justStarted, id, router]);

  // "Want to compete while you train?": not in any of the category's challenges, there's one to
  // join, and they haven't said "Not now" too often (ProgramChallengeLink.js shouldSuggest).
  const suggested = challengeCategory && challengesLoaded ? focusFirst(joinableInCategory(challenges, challengeCategory), id).slice(0, 8) : [];
  const suggestionReady = Boolean(challengeCategory && challengesLoaded && suggestionState.loaded);
  if (suggestionReady && suggestionDecided === null) {
    // Adjusting state while rendering (React's pattern for state derived once from loaded data).
    setSuggestionDecided(
      suggested.length > 0 &&
        !isInCategoryChallenge(challenges, challengeCategory) &&
        shouldSuggest({ programId: id, dismissal: suggestionState.dismissals[id], today: suggestionState.today, justStarted: startedOnArrival })
    );
  }
  useEffect(() => {
    if (suggestionDecided) markSuggestionShown(id, suggestionState.today);
  }, [suggestionDecided, id, suggestionState.today]);
  const showSuggestion =
    suggestionDecided === true && !suggestionClosed && !logPrompt && suggested.length > 0 && !isInCategoryChallenge(challenges, challengeCategory);

  if (!program) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-background px-6 text-center">
        <p className="text-lg font-bold text-foreground">Program not found</p>
        <button
          onClick={() => router.push("/programs")}
          className="rounded-full bg-rival-red px-5 py-2.5 text-sm font-bold text-white"
        >
          Back to Programs
        </button>
      </div>
    );
  }

  if (status === "not-enrolled") {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-background px-6 text-center">
        <p className="text-lg font-bold text-foreground">You haven&apos;t started {program.title} yet</p>
        <button
          onClick={() => router.push(`/programs/${id}`)}
          className="rounded-full bg-rival-red px-5 py-2.5 text-sm font-bold text-white"
        >
          View Program
        </button>
      </div>
    );
  }

  const showToast = (title, body) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ title, body });
    toastTimer.current = setTimeout(() => setToast(null), 2800);
  };

  // +1 per finished week, +5 for the whole program, each once per account (the server keeps
  // track, so unchecking and re-checking a day can't earn twice).
  const awardWeekPoints = async (weekNumber, title, body) => {
    try {
      const res = await authFetch("/api/points/program-week", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ programId: program.id, week: weekNumber, name: user.firstName, initials: getInitials(user) }),
      });
      if (!res.ok) return;
      const result = await res.json();
      const earned = (result.weekAwarded ? PROGRAM_WEEK_POINTS : 0) + (result.programAwarded ? PROGRAM_COMPLETE_POINTS : 0);
      if (earned > 0) {
        // The points themselves get the celebration pop-up (PointsCelebration.js).
        showToast(title, body);
        refreshPoints();
        requestPointsCheck();
      }
    } catch (err) {
      console.error("Couldn't record program points", err);
    }
  };

  // Saves the alternative the athlete actually picked in the Cardio Converter as what was
  // really done for that exercise slot — see CardioLogContext.js for why this is a flagged
  // local log rather than a leaderboard write (no per-exercise leaderboard exists yet for
  // any TrainingFlow exercise to write into).
  const handleLogSubstitution = ({ exerciseName, amount, unit }) => {
    if (!converterRequest || converterRequest.blank) return;
    const { programId, week, day, section, index, item, parsedAmount } = converterRequest;
    logSubstitution({
      programId,
      week,
      day,
      exerciseKey: `${section}:${index}`,
      exerciseName,
      amount,
      unit,
      originalExerciseName: item.name,
      originalAmount: parsedAmount.amount,
      originalUnit: parsedAmount.unit,
    });
    showToast("Swap logged", `Logged ${exerciseName} in place of ${item.name}.`);
    setConverterRequest(null);
  };

  const handleDayToggle = (week, day, totalDays) => {
    const wasComplete = getCompletedDays(program, week.week).includes(day.day);
    const completedCountBefore = getCompletedDays(program, week.week).length;
    toggleDayComplete(program.id, week.week, day.day, totalDays);
    // For the daily "log it" reminder (only programs linked to a challenge category).
    if (challengeCategory) recordProgramWorkout(program.id, !wasComplete);

    if (wasComplete) return; // unchecking — no celebration, no notification

    // The Friends feed (app/lib/server/socialStore.js). Best effort.
    if (user) {
      authFetch("/api/social", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "workout", programId: program.id, week: week.week, day: day.day }),
      }).catch(() => {});
    }

    // In a challenge this workout can be logged to: offer to log it (never logged automatically).
    const loggable = challengeCategory ? loggableInCategory(challenges, challengeCategory) : [];
    if (loggable.length > 0) setLogPrompt(loggable);

    const willFinishWeek = completedCountBefore + 1 >= totalDays;
    const isCurrentWeek = week.week === program.currentWeek;

    if (willFinishWeek && isCurrentWeek) {
      let title;
      let body;
      if (week.week >= program.duration) {
        title = "Program complete! 🏆";
        body = `You finished all ${program.duration} weeks of ${program.title}.`;
        firePushNotification("Program complete! 🏆", `You finished ${program.title}.`);
      } else {
        const nextWeek = week.week + 1;
        title = "Week complete!";
        body = `Nice work — moving on to Week ${nextWeek}.`;
        firePushNotification("Week complete!", `Moving on to Week ${nextWeek} of ${program.title}.`);
      }
      showToast(title, body);
      if (user) awardWeekPoints(week.week, title, body);
    } else {
      // The log prompt already says "Nice work!".
      if (loggable.length === 0) showToast("Nice work!", "Day complete.");
      firePushNotification("Nice work! 💪", "Day complete.");
    }
  };

  const viewedIndex = weeks.findIndex((w) => w.week === viewedWeek);

  const goToIndex = (index) => {
    const clamped = Math.max(0, Math.min(weeks.length - 1, index));
    const child = scrollRef.current?.children[clamped];
    if (child) child.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
  };

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el || el.clientWidth === 0) return;
    const index = Math.round(el.scrollLeft / el.clientWidth);
    const week = weeks[index]?.week;
    if (week && week !== viewedWeek) setViewedWeek(week);
  };

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-border-subtle bg-background/90 px-4 py-3 backdrop-blur">
        <button onClick={() => router.push("/programs")} aria-label="Back" className="text-foreground-secondary hover:text-foreground">
          <BackIcon />
        </button>
        <h1 className="min-w-0 flex-1 truncate text-base font-bold text-foreground">{program.title}</h1>
        {converterAvailable && (
          <button
            onClick={() => setConverterRequest({ blank: true })}
            aria-label="Cardio Converter"
            className="shrink-0 text-muted-2 hover:text-foreground"
          >
            <SwapHeaderIcon />
          </button>
        )}
        <button
          onClick={() => router.push(`/programs/${id}`)}
          className="shrink-0 text-xs font-semibold text-rival-red"
        >
          Details
        </button>
      </header>

      <div className="pt-3">
        <ProgramEvents
          program={program}
          schedule={schedule}
          today={today}
          onAdd={() => setEventSheet({ initial: { programId: program.id } })}
          onEdit={(event) => setEventSheet({ initial: event })}
        />
      </div>

      <div className="mx-auto flex w-full max-w-md items-center justify-between px-4 py-3">
        <button
          onClick={() => goToIndex(viewedIndex - 1)}
          disabled={viewedIndex <= 0}
          aria-label="Previous week"
          className="rounded-full p-2 text-muted transition hover:text-foreground disabled:opacity-20"
        >
          <ChevronIcon direction="left" />
        </button>
        <div className="text-center">
          <p className="text-sm font-bold text-foreground">
            Week {viewedWeek} of {program.duration}
          </p>
          {viewedWeek === program.currentWeek && (
            <p className="mt-0.5 text-[10px] font-bold tracking-wide text-rival-red">CURRENT WEEK</p>
          )}
        </div>
        <button
          onClick={() => goToIndex(viewedIndex + 1)}
          disabled={viewedIndex >= weeks.length - 1}
          aria-label="Next week"
          className="rounded-full p-2 text-muted transition hover:text-foreground disabled:opacity-20"
        >
          <ChevronIcon direction="right" />
        </button>
      </div>

      <div className="mx-auto flex w-full max-w-md flex-wrap justify-center gap-1.5 px-4 pb-3">
        {weeks.map((w, i) => {
          const days = getDaysForWeek(program, w);
          const isWeekComplete = getCompletedDays(program, w.week).length >= days.length;
          const isViewed = w.week === viewedWeek;
          return (
            <button
              key={w.week}
              onClick={() => goToIndex(i)}
              aria-label={`Jump to Week ${w.week}`}
              className={`h-2 rounded-full transition-all ${
                isViewed ? "w-5 bg-rival-red" : isWeekComplete ? "w-2 bg-emerald-500" : "w-2 bg-surface-raised"
              }`}
            />
          );
        })}
      </div>

      <main
        ref={scrollRef}
        onScroll={handleScroll}
        className="no-scrollbar flex flex-1 snap-x snap-mandatory overflow-x-auto"
      >
        {weeks.map((w) => (
          <WeekPanel
            key={w.week}
            program={program}
            week={w}
            onDayToggle={handleDayToggle}
            onSwapExercise={converterAvailable ? setConverterRequest : null}
            schedule={schedule}
            today={today}
          />
        ))}
      </main>

      {showSuggestion && (
        <ChallengeSuggestionSheet
          programId={id}
          category={challengeCategory}
          challenges={suggested}
          onNotNow={() => {
            suggestionState.dismiss(id);
            setSuggestionClosed(true);
          }}
        />
      )}
      {logPrompt && <LogWorkoutPrompt category={challengeCategory} challenges={logPrompt} onLater={() => setLogPrompt(null)} />}

      {toast && (
        <div className="fixed inset-x-0 top-16 z-50 flex justify-center px-4" aria-live="polite">
          <div className="animate-toast-in flex items-center gap-3 rounded-2xl border border-border-subtle bg-surface-raised px-4 py-3 shadow-lg">
            <span className="text-lg" aria-hidden>
              🔔
            </span>
            <div className="min-w-0">
              <p className="text-sm font-bold text-foreground">{toast.title}</p>
              <p className="mt-0.5 text-xs text-muted">{toast.body}</p>
            </div>
          </div>
        </div>
      )}

      {eventSheet && <EventSheet initial={eventSheet.initial} onClose={() => setEventSheet(null)} />}

      {converterRequest && (
        <CardioConverterSheet
          onClose={() => setConverterRequest(null)}
          initialExerciseName={converterRequest.blank ? undefined : converterRequest.cardioName}
          initialAmount={converterRequest.blank ? undefined : converterRequest.parsedAmount.amount}
          initialUnit={converterRequest.blank ? undefined : converterRequest.parsedAmount.unit}
          onLogSubstitution={converterRequest.blank ? undefined : handleLogSubstitution}
        />
      )}
    </div>
  );
}
