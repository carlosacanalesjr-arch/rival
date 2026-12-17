import { getVerifiedUser, getUserSupabase } from "@/app/lib/server/auth";
import { editableLevelKeys } from "@/app/lib/programsData";
import {
  EditError,
  applyChange,
  copyLevelChange,
  findEditableProgram,
  loadUploaded,
  removeOwnChange,
  revertDayChange,
  saveDayChange,
} from "@/app/lib/server/programContent";

export const dynamic = "force-dynamic";

// Admin only. The program day editor (Admin > Programs), level by level:
//   GET ?programId=                        which levels have their own workouts { storage, own: { levelKey: updatedAt } }
//   POST { action: "saveDay", programId, levelKey, week, day, content }   save one day
//   POST { action: "revertDay", programId, levelKey, week, day }          one day back to the shared/built-in one
//   POST { action: "copy", programId, fromKey, toKey }                    replace a level with a copy of another
//   POST { action: "removeOwn", programId, levelKey }                     a level uses the shared workouts again
// Writes go into the same table and log as CSV uploads (Admin > Upload), so the latest change can
// be undone there. Members' enrollment and progress are never touched.

const bad = (error, status = 400) => Response.json({ error }, { status });
const whole = (v, min, max) => (Number.isInteger(v) && v >= min && v <= max ? v : null);

export async function GET(request) {
  const caller = await getVerifiedUser(request);
  if (!caller?.isAdmin) return bad("Forbidden", 403);
  const programId = new URL(request.url).searchParams.get("programId") || "";
  try {
    const program = findEditableProgram(programId);
    const { storage, updated } = await loadUploaded(getUserSupabase(request), program.id);
    const own = {};
    for (const key of editableLevelKeys(program)) {
      const at = updated.get(`${program.id}|${key}`);
      if (at) own[key] = at;
    }
    return Response.json({ storage, own });
  } catch (err) {
    if (err instanceof EditError) return bad(err.message, err.status);
    console.error("Loading program levels failed", err);
    return bad("Couldn't load this program. Try again.", 500);
  }
}

export async function POST(request) {
  const caller = await getVerifiedUser(request);
  if (!caller?.isAdmin) return bad("Forbidden", 403);
  const body = (await request.json().catch(() => null)) || {};
  const db = getUserSupabase(request);
  try {
    let c;
    if (body.action === "copy") {
      const program = findEditableProgram(body.programId, body.toKey);
      findEditableProgram(body.programId, body.fromKey);
      const { storage, uploaded } = await loadUploaded(db, program.id);
      if (storage === "unavailable") return bad("Saving needs the program_sheet_sync SQL. Run supabase/migrations/20261226000000_program_sheet_sync.sql in Supabase first.", 503);
      c = copyLevelChange(program, body.fromKey, body.toKey, uploaded);
    } else {
      const program = findEditableProgram(body.programId, body.levelKey);
      const { storage, uploaded } = await loadUploaded(db, program.id);
      if (storage === "unavailable") return bad("Saving needs the program_sheet_sync SQL. Run supabase/migrations/20261226000000_program_sheet_sync.sql in Supabase first.", 503);
      if (body.action === "removeOwn") c = removeOwnChange(program, body.levelKey, uploaded);
      else {
        const week = whole(body.week, 1, 52);
        const day = whole(body.day, 1, 7);
        if (!week || !day) return bad("Pick a week and day");
        if (body.action === "saveDay") c = saveDayChange(program, body.levelKey, uploaded, week, day, body.content);
        else if (body.action === "revertDay") c = revertDayChange(program, body.levelKey, uploaded, week, day);
        else return bad("Unknown action");
      }
    }
    return Response.json(await applyChange(db, c));
  } catch (err) {
    if (err instanceof EditError) return bad(err.message, err.status);
    console.error("Program editor change failed", err);
    return bad("Couldn't save. Nothing was changed.", 500);
  }
}
