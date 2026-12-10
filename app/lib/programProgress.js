"use client";

import { supabase } from "@/app/lib/supabase";

// Reads and writes members' program enrollment and progress in Supabase
// (supabase/migrations/20261217000000_program_enrollments.sql). Row-level security limits every
// member to their own rows.

const TABLE = "program_enrollments";
const COLUMNS =
  "program_id, enrolled, level, agency_focus, current_week, current_day, completed_days, completed_exercises, " +
  "started_at, completed_at, has_completed_level, rounds_completed_at_level, client_updated_at";

// "That table/function doesn't exist" (the migration hasn't been run yet).
const isMissing = (error) => ["PGRST205", "PGRST202", "42P01", "42883"].includes(error?.code);

// What the app keeps on each program for the member (ProgramsContext.js).
export const ENROLLMENT_DEFAULTS = {
  joined: false,
  enrolledLevel: null,
  enrolledFocus: null,
  currentWeek: 0,
  currentDay: 1,
  completedDays: {},
  completedExercises: {},
  startedAt: null,
  completedAt: null,
  hasCompletedLevel: false,
  roundsCompletedAtLevel: 0,
};

export const pickEnrollment = (p) => ({
  joined: Boolean(p.joined),
  enrolledLevel: p.enrolledLevel ?? null,
  enrolledFocus: p.enrolledFocus ?? null,
  currentWeek: p.currentWeek || 0,
  currentDay: p.currentDay || 1,
  completedDays: p.completedDays || {},
  completedExercises: p.completedExercises || {},
  startedAt: p.startedAt ?? null,
  completedAt: p.completedAt ?? null,
  hasCompletedLevel: Boolean(p.hasCompletedLevel),
  roundsCompletedAtLevel: p.roundsCompletedAtLevel || 0,
});

export function rowToEnrollment(row) {
  return {
    joined: row.enrolled,
    enrolledLevel: row.level,
    enrolledFocus: row.agency_focus,
    currentWeek: row.current_week,
    currentDay: row.current_day,
    completedDays: row.completed_days || {},
    completedExercises: row.completed_exercises || {},
    startedAt: row.started_at,
    completedAt: row.completed_at,
    hasCompletedLevel: row.has_completed_level,
    roundsCompletedAtLevel: row.rounds_completed_at_level,
    updatedAt: Number(row.client_updated_at) || 0,
  };
}

function enrollmentToRow(userId, programId, e, updatedAt) {
  return {
    user_id: userId,
    program_id: programId,
    enrolled: e.joined,
    level: e.enrolledLevel,
    agency_focus: e.enrolledFocus,
    current_week: e.currentWeek,
    current_day: e.currentDay,
    completed_days: e.completedDays,
    completed_exercises: e.completedExercises,
    started_at: e.startedAt,
    completed_at: e.completedAt,
    has_completed_level: e.hasCompletedLevel,
    rounds_completed_at_level: e.roundsCompletedAtLevel,
    client_updated_at: updatedAt,
  };
}

// The member's saved progress: { status: "ok", byProgram } | { status: "unavailable" } (table not
// created yet) | { status: "error" }.
export async function loadEnrollments(userId) {
  const { data, error } = await supabase.from(TABLE).select(COLUMNS).eq("user_id", userId);
  if (isMissing(error)) return { status: "unavailable" };
  if (error) {
    console.error("Couldn't load program progress", error);
    return { status: "error" };
  }
  return { status: "ok", byProgram: Object.fromEntries((data || []).map((row) => [row.program_id, rowToEnrollment(row)])) };
}

// Enrolled members per program ({} if they can't be read yet).
export async function loadEnrolledCounts() {
  const { data, error } = await supabase.rpc("program_enrollment_counts");
  if (error) {
    if (!isMissing(error)) console.error("Couldn't load program counts", error);
    return {};
  }
  return Object.fromEntries((data || []).map((row) => [row.program_id, Number(row.enrolled) || 0]));
}

// Saves one program's progress. Returns { status: "ok", saved } with what the database now holds
// (a newer save from another device wins), { status: "unavailable" } or { status: "error" }.
export async function saveEnrollment(userId, programId, enrollment, updatedAt) {
  const { data, error } = await supabase
    .from(TABLE)
    .upsert(enrollmentToRow(userId, programId, enrollment, updatedAt), { onConflict: "user_id,program_id" })
    .select(COLUMNS)
    .single();
  if (isMissing(error)) return { status: "unavailable" };
  if (error) {
    console.error("Couldn't save program progress", error);
    return { status: "error" };
  }
  return { status: "ok", saved: rowToEnrollment(data) };
}
