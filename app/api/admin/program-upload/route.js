import crypto from "node:crypto";
import { getVerifiedUser, getUserSupabase } from "@/app/lib/server/auth";
import { MAX_CSV_BYTES, parseProgramCsv, planUpload, stableJson, summarizePlan } from "@/app/lib/programUpload";

export const dynamic = "force-dynamic";

// Admin only. Uploading program workouts as a CSV file (Admin > Upload):
//   GET                                                 the upload log
//   POST { action: "preview", csv, fileName }           what the file would add, change and remove,
//                                                       plus errors by row. Changes nothing.
//   POST { action: "confirm", csv, fileName, planHash } checks the same file again and applies it,
//                                                       only if it makes exactly the changes
//                                                       previewed (planHash)
//   POST { action: "undo", syncId }                     puts back the workouts from before the
//                                                       latest upload
// Writes go through the database functions in 20261226000000_program_sheet_sync.sql, which also
// check the caller is the trainer. Members' enrollment and progress are never touched.

const MISSING = new Set(["PGRST205", "42P01", "PGRST202", "42883"]);
const isMissing = (error) => Boolean(error && (MISSING.has(error.code) || /does not exist|schema cache/i.test(error.message || "")));
const RUN_MIGRATION = "Run supabase/migrations/20261226000000_program_sheet_sync.sql in Supabase first (SQL Editor).";
const bad = (error, status = 400) => Response.json({ error }, { status });

async function loadUploaded(db) {
  const { data, error } = await db.from("program_sheet_content").select("program_id, level_key, content");
  if (error) {
    if (isMissing(error)) return { storage: "unavailable", uploaded: new Map() };
    throw new Error(error.message);
  }
  return { storage: "ok", uploaded: new Map(data.map((r) => [`${r.program_id}|${r.level_key}`, r.content])) };
}

function hashChanges(changes) {
  const stable = changes.map((c) => [c.programId, c.levelKey, c.before, c.after]);
  return crypto.createHash("sha256").update(stableJson(stable)).digest("hex").slice(0, 32);
}

function readFile(body) {
  if (typeof body.csv !== "string" || !body.csv.trim()) return { error: "Choose a CSV file first." };
  if (Buffer.byteLength(body.csv, "utf8") > MAX_CSV_BYTES) return { error: "The file is too big (2 MB at most). Split it into a few files." };
  const fileName = typeof body.fileName === "string" ? body.fileName.slice(0, 200) : "";
  return { csv: body.csv, fileName };
}

async function buildPreview(db, csv, fileName) {
  const { storage, uploaded } = await loadUploaded(db);
  const parsed = parseProgramCsv(csv);
  const plan = planUpload(parsed, uploaded);
  return {
    fileName,
    fileError: parsed.fileError || null,
    storage,
    programs: parsed.tabs,
    errors: parsed.errors,
    warnings: parsed.warnings,
    changes: plan.changes,
    unchanged: plan.unchanged,
    notInFile: plan.notInFile,
    planHash: plan.changes.length ? hashChanges(plan.changes) : null,
  };
}

// What the page needs about each change (not the full before/after workouts).
function forClient(preview) {
  return {
    ...preview,
    changes: preview.changes.map((c) => ({
      programId: c.programId,
      programTitle: c.programTitle,
      levelKey: c.levelKey,
      diff: c.diff,
      counts: c.counts,
      shorter: c.shorter || null,
      firstUpload: !c.before,
    })),
  };
}

export async function GET(request) {
  const caller = await getVerifiedUser(request);
  if (!caller?.isAdmin) return Response.json({ error: "Forbidden" }, { status: 403 });
  const { data, error } = await getUserSupabase(request)
    .from("program_sheet_syncs")
    .select("id, created_at, created_by_email, sheet_title, summary, undone_at, undone_by_email")
    .order("id", { ascending: false })
    .limit(25);
  let storage = "ok";
  if (error) {
    if (!isMissing(error)) console.error("Couldn't load the upload log", error);
    storage = isMissing(error) ? "unavailable" : "error";
  }
  return Response.json({
    storage,
    history: (data || []).map(({ sheet_title, ...h }) => ({ ...h, file_name: sheet_title })),
  });
}

export async function POST(request) {
  const caller = await getVerifiedUser(request);
  if (!caller?.isAdmin) return Response.json({ error: "Forbidden" }, { status: 403 });
  const body = (await request.json().catch(() => null)) || {};
  const db = getUserSupabase(request);

  if (body.action === "preview" || body.action === "confirm") {
    const file = readFile(body);
    if (file.error) return bad(file.error);
    let preview;
    try {
      preview = await buildPreview(db, file.csv, file.fileName);
    } catch (err) {
      console.error("Upload preview failed", err);
      return bad("Couldn't check the file. Try again.", 500);
    }
    if (body.action === "preview") return Response.json(forClient(preview));

    if (preview.storage === "unavailable") return bad(RUN_MIGRATION, 503);
    if (!preview.changes.length) return Response.json({ error: "Nothing to change: the app already matches this file.", preview: forClient(preview) }, { status: 409 });
    if (preview.planHash !== body.planHash) {
      return Response.json(
        { error: "The app's workouts changed since the preview (another upload or undo). Here's the new preview: check it and confirm again.", preview: forClient(preview) },
        { status: 409 }
      );
    }
    const changes = preview.changes.map((c) => ({ program_id: c.programId, level_key: c.levelKey, before: c.before, after: c.after }));
    const { data, error } = await db.rpc("apply_program_sheet_sync", {
      p_changes: changes,
      p_summary: summarizePlan(preview),
      p_sheet_title: file.fileName,
    });
    if (error) {
      if (isMissing(error)) return bad(RUN_MIGRATION, 503);
      if (/stale/.test(error.message)) return bad("Another upload or undo happened at the same time. Check the file again.", 409);
      if (/not_trainer/.test(error.message)) return bad("Forbidden", 403);
      console.error("Applying the upload failed", error);
      return bad("Couldn't save the upload. Nothing was changed.", 500);
    }
    return Response.json({ ok: true, syncId: data, summary: summarizePlan(preview) });
  }

  if (body.action === "undo") {
    const syncId = Number(body.syncId);
    if (!Number.isInteger(syncId) || syncId < 1) return bad("Upload not found");
    const { error } = await db.rpc("undo_program_sheet_sync", { p_sync_id: syncId });
    if (error) {
      if (isMissing(error)) return bad(RUN_MIGRATION, 503);
      if (/not_latest/.test(error.message)) return bad("Only the most recent upload can be undone. Refresh to see the latest.", 409);
      if (/not_trainer/.test(error.message)) return bad("Forbidden", 403);
      console.error("Undoing the upload failed", error);
      return bad("Couldn't undo the upload. Nothing was changed.", 500);
    }
    return Response.json({ ok: true });
  }

  return bad("Unknown action");
}
