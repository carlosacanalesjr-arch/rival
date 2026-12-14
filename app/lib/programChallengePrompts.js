"use client";

import { supabase } from "@/app/lib/supabase";
import { challengeToday } from "@/app/lib/runningGoals";

// Per member, per program: how many times they said "Not now" to joining a challenge, and the last
// day they checked off a workout (for the daily reminder). Stored in Supabase
// (supabase/migrations/20261219000000_program_challenge_prompts.sql). Until that's run, "Not now"
// is remembered on this device instead and workouts aren't recorded; nothing else changes.

const TABLE = "program_challenge_prompts";
const MAX_DISMISSALS = 2;

const isMissing = (error) => ["PGRST205", "42P01"].includes(error?.code);
const localKey = (userId, programId) => `kairos_challenge_suggestion_v1:${userId}:${programId}`;

function localDismissals(userId, programId) {
  try {
    return Number(window.localStorage.getItem(localKey(userId, programId))) || 0;
  } catch {
    return 0;
  }
}

// Has the member said "Not now" twice for this program? (A failed read counts as yes, so a hiccup
// never shows the suggestion to someone who turned it down.)
export async function suggestionDismissed(userId, programId) {
  const { data, error } = await supabase
    .from(TABLE)
    .select("suggestion_dismissals")
    .eq("user_id", userId)
    .eq("program_id", programId)
    .maybeSingle();
  if (error && !isMissing(error)) {
    console.error("Couldn't read challenge suggestion state", error);
    return true;
  }
  const stored = data?.suggestion_dismissals || 0;
  return Math.max(stored, localDismissals(userId, programId)) >= MAX_DISMISSALS;
}

// One more "Not now" for this program.
export async function dismissSuggestion(userId, programId) {
  const count = localDismissals(userId, programId) + 1;
  try {
    window.localStorage.setItem(localKey(userId, programId), String(count));
  } catch {
    // The account copy below still counts it.
  }
  const { data } = await supabase
    .from(TABLE)
    .select("suggestion_dismissals")
    .eq("user_id", userId)
    .eq("program_id", programId)
    .maybeSingle();
  const next = Math.min(10, Math.max(count, (data?.suggestion_dismissals || 0) + 1));
  const { error } = await supabase
    .from(TABLE)
    .upsert({ user_id: userId, program_id: programId, suggestion_dismissals: next, updated_at: new Date().toISOString() }, { onConflict: "user_id,program_id" });
  if (error && !isMissing(error)) console.error("Couldn't save challenge suggestion state", error);
}

// The member checked off a workout in this program (for the daily reminder).
export async function recordWorkout(userId, programId) {
  const now = new Date().toISOString();
  const { error } = await supabase
    .from(TABLE)
    .upsert(
      { user_id: userId, program_id: programId, last_workout_on: challengeToday(), last_workout_at: now, updated_at: now },
      { onConflict: "user_id,program_id" }
    );
  if (error && !isMissing(error)) console.error("Couldn't record the workout", error);
}
