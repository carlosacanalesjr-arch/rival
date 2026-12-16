import crypto from "node:crypto";
import { getVerifiedUser, getUserSupabase } from "@/app/lib/server/auth";
import { readProgramSheet, sheetsSetupStatus, SheetsError } from "@/app/lib/server/googleSheets";
import { parseSheetTabs, planSync, stableJson, summarizePlan } from "@/app/lib/programSheet";

export const dynamic = "force-dynamic";

// Admin only. Syncing program workouts from the Google Sheet:
//   GET                                   setup status and the sync log
//   POST { action: "preview" }            reads the sheet; what would be added, changed, removed,
//                                         plus errors by tab and row. Changes nothing.
//   POST { action: "confirm", planHash }  reads the sheet again and applies it, only if it would
//                                         make exactly the changes previewed (planHash)
//   POST { action: "undo", syncId }       puts back the workouts from before the latest sync
// Writes go through the database functions in 20261226000000_program_sheet_sync.sql, which also
// check the caller is the trainer.

const MISSING = new Set(["PGRST205", "42P01", "PGRST202", "42883"]);
const isMissing = (error) => Boolean(error && (MISSING.has(error.code) || /does not exist|schema cache/i.test(error.message || "")));
const RUN_MIGRATION = "Run supabase/migrations/20261226000000_program_sheet_sync.sql in Supabase first (SQL Editor).";

async function loadSynced(db) {
  const { data, error } = await db.from("program_sheet_content").select("program_id, level_key, content");
  if (error) {
    if (isMissing(error)) return { storage: "unavailable", synced: new Map() };
    throw new Error(error.message);
  }
  return { storage: "ok", synced: new Map(data.map((r) => [`${r.program_id}|${r.level_key}`, r.content])) };
}

function hashChanges(changes) {
  const stable = changes.map((c) => [c.programId, c.levelKey, c.before, c.after]);
  return crypto.createHash("sha256").update(stableJson(stable)).digest("hex").slice(0, 32);
}

async function buildPreview(db) {
  const [{ spreadsheetTitle, tabs }, { storage, synced }] = await Promise.all([readProgramSheet(), loadSynced(db)]);
  const parsed = parseSheetTabs(tabs);
  const plan = planSync(parsed, synced);
  return {
    spreadsheetTitle,
    storage,
    tabs: parsed.tabs,
    errors: parsed.errors,
    warnings: parsed.warnings,
    changes: plan.changes,
    unchanged: plan.unchanged,
    notInSheet: plan.notInSheet,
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
      tab: c.tab,
      diff: c.diff,
      counts: c.counts,
      shorter: c.shorter || null,
      firstSync: !c.before,
    })),
  };
}

function sheetsFailure(err) {
  if (err instanceof SheetsError) return Response.json({ error: err.message }, { status: err.status });
  console.error("Sheets sync failed", err);
  return Response.json({ error: "Something went wrong reading the sheet. Try again." }, { status: 500 });
}

export async function GET(request) {
  const caller = await getVerifiedUser(request);
  if (!caller?.isAdmin) return Response.json({ error: "Forbidden" }, { status: 403 });
  const db = getUserSupabase(request);
  const { data, error } = await db
    .from("program_sheet_syncs")
    .select("id, created_at, created_by_email, sheet_title, summary, undone_at, undone_by_email")
    .order("id", { ascending: false })
    .limit(25);
  let storage = "ok";
  if (error) {
    if (!isMissing(error)) console.error("Couldn't load the sync log", error);
    storage = isMissing(error) ? "unavailable" : "error";
  }
  return Response.json({ setup: sheetsSetupStatus(), storage, history: data || [] });
}

export async function POST(request) {
  const caller = await getVerifiedUser(request);
  if (!caller?.isAdmin) return Response.json({ error: "Forbidden" }, { status: 403 });
  const body = (await request.json().catch(() => null)) || {};
  const db = getUserSupabase(request);

  if (body.action === "preview") {
    try {
      return Response.json(forClient(await buildPreview(db)));
    } catch (err) {
      return sheetsFailure(err);
    }
  }

  if (body.action === "confirm") {
    let preview;
    try {
      preview = await buildPreview(db);
    } catch (err) {
      return sheetsFailure(err);
    }
    if (preview.storage === "unavailable") return Response.json({ error: RUN_MIGRATION }, { status: 503 });
    if (!preview.changes.length) return Response.json({ error: "Nothing to change: the app already matches the sheet.", preview: forClient(preview) }, { status: 409 });
    if (preview.planHash !== body.planHash) {
      return Response.json(
        { error: "The sheet or the app's workouts changed since the preview. Here's the new preview: check it and confirm again.", preview: forClient(preview) },
        { status: 409 }
      );
    }
    const changes = preview.changes.map((c) => ({ program_id: c.programId, level_key: c.levelKey, before: c.before, after: c.after }));
    const { data, error } = await db.rpc("apply_program_sheet_sync", {
      p_changes: changes,
      p_summary: summarizePlan(preview),
      p_sheet_title: preview.spreadsheetTitle || "",
    });
    if (error) {
      if (isMissing(error)) return Response.json({ error: RUN_MIGRATION }, { status: 503 });
      if (/stale/.test(error.message)) {
        return Response.json({ error: "Another sync or undo happened at the same time. Preview again." }, { status: 409 });
      }
      if (/not_trainer/.test(error.message)) return Response.json({ error: "Forbidden" }, { status: 403 });
      console.error("Applying the sync failed", error);
      return Response.json({ error: "Couldn't save the sync. Nothing was changed." }, { status: 500 });
    }
    return Response.json({ ok: true, syncId: data, summary: summarizePlan(preview) });
  }

  if (body.action === "undo") {
    const syncId = Number(body.syncId);
    if (!Number.isInteger(syncId) || syncId < 1) return Response.json({ error: "Sync not found" }, { status: 400 });
    const { error } = await db.rpc("undo_program_sheet_sync", { p_sync_id: syncId });
    if (error) {
      if (isMissing(error)) return Response.json({ error: RUN_MIGRATION }, { status: 503 });
      if (/not_latest/.test(error.message)) {
        return Response.json({ error: "Only the most recent sync can be undone. Refresh to see the latest." }, { status: 409 });
      }
      if (/not_trainer/.test(error.message)) return Response.json({ error: "Forbidden" }, { status: 403 });
      console.error("Undoing the sync failed", error);
      return Response.json({ error: "Couldn't undo the sync. Nothing was changed." }, { status: 500 });
    }
    return Response.json({ ok: true });
  }

  return Response.json({ error: "Unknown action" }, { status: 400 });
}
