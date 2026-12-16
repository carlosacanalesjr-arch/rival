"use client";

import { useCallback, useEffect, useState } from "react";
import { authFetch } from "@/app/lib/authFetch";
import { usePrograms } from "@/app/lib/ProgramsContext";
import { clearLocalDayEdits } from "@/app/lib/ExerciseContentContext";

// Admin > Sheets: sync program workouts from the Google Sheet. "Read the sheet" shows what would
// be added, changed or removed, and any errors by tab and row; nothing changes until Confirm.
// Every confirmed sync is logged, and the latest one can be undone. Members' enrollment and
// progress are never touched (app/lib/programSheet.js).

const TEMPLATE_URL = "/templates/program-sheet-template.csv";
const GUIDE_URL = "https://github.com/carlosacanalesjr-arch/rival/blob/main/docs/google-sheets-sync.md";

const formatWhen = (iso) =>
  new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
const levelText = (levelKey) => (levelKey && levelKey !== "flat" ? ` · ${levelKey}` : "");
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

function Card({ title, children, right }) {
  return (
    <section className="rounded-2xl border border-border-subtle bg-surface p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-extrabold text-foreground">{title}</h2>
        {right}
      </div>
      <div className="mt-3">{children}</div>
    </section>
  );
}

function StatusLine({ ok, children }) {
  return (
    <li className="flex items-start gap-2 text-xs">
      <span className={`mt-0.5 h-2 w-2 shrink-0 rounded-full ${ok ? "bg-emerald-500" : "bg-amber-500"}`} aria-hidden />
      <span className="text-foreground-secondary">{children}</span>
    </li>
  );
}

function SetupCard({ setup }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard?.writeText(setup.serviceAccountEmail).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };
  return (
    <Card title="Setup">
      <ul className="space-y-2">
        <StatusLine ok={setup.keyStatus === "ok"}>
          {setup.keyStatus === "ok"
            ? "Service account key is set."
            : setup.keyStatus === "missing"
              ? "GOOGLE_SERVICE_ACCOUNT_KEY isn't set in Vercel yet."
              : "GOOGLE_SERVICE_ACCOUNT_KEY isn't a valid JSON key. Paste the whole key file again."}
        </StatusLine>
        <StatusLine ok={setup.sheetIdStatus === "ok"}>
          {setup.sheetIdStatus === "ok" ? (
            <>
              Sheet is set.{" "}
              <a href={setup.sheetUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-rival-red">
                Open sheet
              </a>
            </>
          ) : setup.sheetIdStatus === "missing" ? (
            "GOOGLE_PROGRAMS_SHEET_ID isn't set in Vercel yet."
          ) : (
            "GOOGLE_PROGRAMS_SHEET_ID should be the sheet's link or id."
          )}
        </StatusLine>
      </ul>
      {setup.serviceAccountEmail && (
        <div className="mt-3 rounded-xl bg-background p-3">
          <p className="text-[11px] text-muted-2">Share the sheet with this email as a Viewer:</p>
          <div className="mt-1 flex items-center gap-2">
            <code className="min-w-0 flex-1 break-all text-xs text-foreground">{setup.serviceAccountEmail}</code>
            <button type="button" onClick={copy} className="shrink-0 text-xs font-bold text-rival-red">
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs font-semibold">
        <a href={TEMPLATE_URL} download className="text-rival-red">
          Download template (CSV)
        </a>
        <a href={GUIDE_URL} target="_blank" rel="noopener noreferrer" className="text-rival-red">
          Setup guide
        </a>
      </div>
    </Card>
  );
}

function IssueList({ items, tone }) {
  const byTab = new Map();
  for (const it of items) {
    if (!byTab.has(it.tab)) byTab.set(it.tab, []);
    byTab.get(it.tab).push(it);
  }
  return (
    <div className="space-y-3">
      {[...byTab.entries()].map(([tab, list]) => (
        <div key={tab}>
          <p className="text-xs font-bold text-foreground">Tab “{tab}”</p>
          <ul className="mt-1 space-y-1">
            {list.map((it, i) => (
              <li key={i} className={`text-xs ${tone}`}>
                <span className="font-semibold">Row {it.row}:</span> {it.message}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

const KIND_STYLE = {
  added: { sign: "+", tone: "text-emerald-400", label: "Added" },
  changed: { sign: "~", tone: "text-amber-500", label: "Changed" },
  removed: { sign: "−", tone: "text-rival-red", label: "Removed" },
};

function ChangeCard({ change }) {
  const [open, setOpen] = useState(false);
  const { diff, counts } = change;
  return (
    <div className="rounded-xl border border-border-subtle bg-background p-3">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-start justify-between gap-2 text-left">
        <div className="min-w-0">
          <p className="text-sm font-bold text-foreground">
            {change.programTitle}
            <span className="font-semibold text-muted-2">{levelText(change.levelKey)}</span>
          </p>
          <p className="mt-0.5 text-[11px] text-muted-2">
            <span className="text-emerald-400">+{counts.added}</span> · <span className="text-amber-500">~{counts.changed}</span> ·{" "}
            <span className="text-rival-red">−{counts.removed}</span> days
            {diff.weeksAdded.length > 0 && ` · weeks added: ${diff.weeksAdded.join(", ")}`}
            {diff.weeksRemoved.length > 0 && ` · weeks removed: ${diff.weeksRemoved.join(", ")}`}
          </p>
        </div>
        <span className="shrink-0 text-[11px] font-semibold text-rival-red">{open ? "Hide" : "Details"}</span>
      </button>
      {change.shorter && (
        <p className="mt-2 rounded-lg bg-amber-500/10 p-2 text-[11px] text-amber-500">
          The program gets shorter: {change.shorter.from} → {change.shorter.to} weeks. Members past week {change.shorter.to} keep their progress but have no more weeks to do.
        </p>
      )}
      {open && (
        <div className="mt-3 space-y-2 border-t border-border-subtle pt-3">
          {diff.phaseChanges.map((p) => (
            <p key={`phase-${p.week}`} className="text-[11px] text-amber-500">
              Week {p.week} month/phase: {p.from || "none"} → {p.to || "none"}
            </p>
          ))}
          {diff.weeksRemoved.map((wk) => {
            const gone = diff.days.filter((d) => d.week === wk);
            return (
              <p key={`gone-${wk}`} className="text-xs font-bold text-rival-red">
                − Week {wk}
                <span className="font-semibold text-muted-2">
                  {" "}
                  Removed ({plural(gone.length, "day")}, {plural(gone.reduce((n, d) => n + (d.count || 0), 0), "exercise")})
                </span>
              </p>
            );
          })}
          {diff.days.filter((d) => !diff.weeksRemoved.includes(d.week)).map((d) => {
            const style = KIND_STYLE[d.kind];
            return (
              <div key={`${d.week}-${d.day}`}>
                <p className={`text-xs font-bold ${style.tone}`}>
                  {style.sign} Week {d.week} · Day {d.day}
                  <span className="font-semibold text-muted-2">
                    {" "}
                    {style.label}
                    {d.kind !== "changed" ? ` (${plural(d.count, "exercise")})` : ""}
                  </span>
                </p>
                {d.kind !== "removed" && d.details.length > 0 && (
                  <ul className="ml-3 mt-0.5 space-y-0.5">
                    {d.details.map((line, i) => (
                      <li key={i} className="break-words text-[11px] text-muted">
                        {line}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
          {diff.days.length === 0 && <p className="text-[11px] text-muted-2">Only week details changed.</p>}
        </div>
      )}
    </div>
  );
}

function Preview({ preview, onConfirm, busy }) {
  const totals = preview.changes.reduce(
    (t, c) => ({ added: t.added + c.counts.added, changed: t.changed + c.counts.changed, removed: t.removed + c.counts.removed }),
    { added: 0, changed: 0, removed: 0 }
  );
  const blockedTabs = preview.tabs.filter((t) => t.status === "errors");
  const skippedTabs = preview.tabs.filter((t) => t.status === "skipped");
  const canConfirm = preview.changes.length > 0 && preview.storage !== "unavailable";

  return (
    <div className="space-y-4">
      <Card title={`Preview${preview.spreadsheetTitle ? ` · ${preview.spreadsheetTitle}` : ""}`}>
        <p className="text-sm text-foreground">
          {preview.changes.length === 0
            ? "Nothing to change: the app already matches the sheet."
            : `${plural(preview.changes.length, "program")} will change: ${totals.added} days added, ${totals.changed} changed, ${totals.removed} removed.`}
        </p>
        <p className="mt-1 text-[11px] text-muted-2">
          Members keep their enrollment and every day they&apos;ve checked off. Nothing changes until you tap Confirm.
        </p>
        {blockedTabs.length > 0 && (
          <p className="mt-2 text-xs font-semibold text-rival-red">
            {plural(blockedTabs.length, "tab")} with errors won&apos;t be synced until fixed: {blockedTabs.map((t) => `“${t.title}”`).join(", ")}.
          </p>
        )}
        {preview.storage === "unavailable" && (
          <p className="mt-2 rounded-lg bg-amber-500/10 p-2 text-xs text-amber-500">
            Run supabase/migrations/20261226000000_program_sheet_sync.sql in Supabase (SQL Editor) before confirming. The preview works without it.
          </p>
        )}
      </Card>

      {preview.errors.length > 0 && (
        <Card title={`Errors (${preview.errors.length})`}>
          <IssueList items={preview.errors} tone="text-rival-red" />
        </Card>
      )}

      {preview.changes.length > 0 && (
        <Card title="What will change">
          <div className="space-y-2">
            {preview.changes.map((c) => (
              <ChangeCard key={`${c.programId}|${c.levelKey}`} change={c} />
            ))}
          </div>
        </Card>
      )}

      {preview.warnings.length > 0 && (
        <Card title={`Warnings (${preview.warnings.length})`}>
          <p className="mb-2 text-[11px] text-muted-2">These don&apos;t stop the sync.</p>
          <IssueList items={preview.warnings} tone="text-amber-500" />
        </Card>
      )}

      {(preview.unchanged.length > 0 || preview.notInSheet.length > 0 || skippedTabs.length > 0) && (
        <Card title="Left as they are">
          <ul className="space-y-1 text-xs text-muted">
            {preview.unchanged.map((u) => (
              <li key={`u-${u.programId}|${u.levelKey}`}>
                {u.programTitle}
                {levelText(u.levelKey)}: no changes
              </li>
            ))}
            {preview.notInSheet.map((u) => (
              <li key={`n-${u.programId}|${u.levelKey}`}>
                {u.programTitle}
                {levelText(u.levelKey)}: not in the sheet any more, so it keeps its last synced workouts
              </li>
            ))}
            {skippedTabs.map((t) => (
              <li key={`s-${t.title}`}>
                Tab “{t.title}”: skipped ({t.note})
              </li>
            ))}
          </ul>
        </Card>
      )}

      {preview.changes.length > 0 && (
        <button
          type="button"
          onClick={onConfirm}
          disabled={!canConfirm || busy}
          className="min-h-12 w-full rounded-full bg-rival-red px-4 text-sm font-bold text-white disabled:opacity-50"
        >
          {busy ? "Saving…" : `Confirm: update ${plural(preview.changes.length, "program")}`}
        </button>
      )}
    </div>
  );
}

function HistoryCard({ history, storage, onUndo, undoingId }) {
  const [armed, setArmed] = useState(null);
  const latestId = history.find((h) => !h.undone_at)?.id ?? null;
  return (
    <Card title="Sync log">
      {storage === "unavailable" ? (
        <p className="text-xs text-muted-2">The log starts once the program_sheet_sync migration is run in Supabase.</p>
      ) : storage === "error" ? (
        <p className="text-xs text-rival-red">Couldn&apos;t load the log.</p>
      ) : history.length === 0 ? (
        <p className="text-xs text-muted-2">No syncs yet.</p>
      ) : (
        <ul className="space-y-3">
          {history.map((h) => {
            const t = h.summary?.totals || { added: 0, changed: 0, removed: 0 };
            const programs = h.summary?.programs || [];
            return (
              <li key={h.id} className="rounded-xl border border-border-subtle bg-background p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-foreground">{formatWhen(h.created_at)}</p>
                    <p className="text-[11px] text-muted-2">
                      {h.created_by_email || "Admin"}
                      {h.sheet_title ? ` · ${h.sheet_title}` : ""}
                    </p>
                  </div>
                  {h.undone_at ? (
                    <span className="shrink-0 rounded-full bg-surface-raised px-2 py-0.5 text-[10px] font-bold text-muted">Undone</span>
                  ) : h.id === latestId ? (
                    <button
                      type="button"
                      disabled={undoingId === h.id}
                      onClick={() => {
                        if (armed === h.id) {
                          setArmed(null);
                          onUndo(h.id);
                        } else setArmed(h.id);
                      }}
                      className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-bold ${
                        armed === h.id ? "bg-rival-red text-white" : "border border-rival-red/50 text-rival-red"
                      } disabled:opacity-50`}
                    >
                      {undoingId === h.id ? "Undoing…" : armed === h.id ? "Tap again to undo" : "Undo"}
                    </button>
                  ) : null}
                </div>
                <p className="mt-1.5 text-[11px] text-foreground-secondary">
                  +{t.added} added · ~{t.changed} changed · −{t.removed} removed days
                </p>
                <ul className="mt-1 space-y-0.5">
                  {programs.map((p) => (
                    <li key={`${p.programId}|${p.level}`} className="text-[11px] text-muted">
                      {p.programTitle}
                      {p.level ? ` · ${p.level}` : ""}: +{p.added} ~{p.changed} −{p.removed}
                    </li>
                  ))}
                </ul>
                {h.undone_at && (
                  <p className="mt-1 text-[10px] text-muted-2">
                    Undone {formatWhen(h.undone_at)}
                    {h.undone_by_email ? ` by ${h.undone_by_email}` : ""}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

export default function AdminSheetsSync() {
  const { reloadSheetContent } = usePrograms();
  const [status, setStatus] = useState({ loading: true, setup: null, storage: "ok", history: [], error: null });
  const [preview, setPreview] = useState(null);
  const [reading, setReading] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [undoingId, setUndoingId] = useState(null);
  const [message, setMessage] = useState(null); // { tone: "error" | "ok", text }

  const loadStatus = useCallback(() => {
    return authFetch("/api/admin/sheets-sync")
      .then((res) => res.json().then((body) => ({ res, body })))
      .then(({ res, body }) => {
        if (!res.ok) throw new Error(body.error || "Couldn't load");
        setStatus({ loading: false, setup: body.setup, storage: body.storage, history: body.history, error: null });
      })
      .catch((err) => setStatus((s) => ({ ...s, loading: false, error: err.message })));
  }, []);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  const post = async (payload) => {
    const res = await authFetch("/api/admin/sheets-sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const body = await res.json().catch(() => ({}));
    return { res, body };
  };

  const readSheet = async () => {
    setReading(true);
    setMessage(null);
    try {
      const { res, body } = await post({ action: "preview" });
      if (!res.ok) {
        setPreview(null);
        setMessage({ tone: "error", text: body.error || "Couldn't read the sheet." });
      } else setPreview(body);
    } catch {
      setMessage({ tone: "error", text: "Couldn't reach the server. Check your connection." });
    }
    setReading(false);
  };

  const confirm = async () => {
    if (!preview?.planHash) return;
    setConfirming(true);
    setMessage(null);
    try {
      const { res, body } = await post({ action: "confirm", planHash: preview.planHash });
      if (!res.ok) {
        if (body.preview) setPreview(body.preview);
        setMessage({ tone: "error", text: body.error || "Couldn't save the sync. Nothing was changed." });
      } else {
        const cleared = clearLocalDayEdits(preview.changes.map((c) => c.programId));
        const t = body.summary?.totals || { added: 0, changed: 0, removed: 0 };
        setMessage({
          tone: "ok",
          text: `Synced: ${t.added} days added, ${t.changed} changed, ${t.removed} removed.${
            cleared ? ` Cleared ${plural(cleared, "older day edit")} saved on this device.` : ""
          }`,
        });
        setPreview(null);
        await Promise.all([reloadSheetContent(), loadStatus()]);
      }
    } catch {
      setMessage({ tone: "error", text: "Couldn't reach the server. Check your connection." });
    }
    setConfirming(false);
  };

  const undo = async (syncId) => {
    setUndoingId(syncId);
    setMessage(null);
    try {
      const { res, body } = await post({ action: "undo", syncId });
      if (!res.ok) setMessage({ tone: "error", text: body.error || "Couldn't undo the sync." });
      else {
        setMessage({ tone: "ok", text: "Undone: the workouts from before that sync are back." });
        setPreview(null);
        await Promise.all([reloadSheetContent(), loadStatus()]);
      }
    } catch {
      setMessage({ tone: "error", text: "Couldn't reach the server. Check your connection." });
    }
    setUndoingId(null);
  };

  const ready = status.setup?.keyStatus === "ok" && status.setup?.sheetIdStatus === "ok";

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-extrabold text-foreground">Sync from Google Sheets</h1>
        <p className="mt-1 text-sm text-muted-2">
          Update program workouts from your sheet. You&apos;ll see every change first, and nothing changes until you confirm.
        </p>
      </div>

      {status.loading ? (
        <p className="text-sm text-muted-2">Loading…</p>
      ) : status.error ? (
        <p className="text-sm text-rival-red">Couldn&apos;t load: {status.error}</p>
      ) : (
        <SetupCard setup={status.setup} />
      )}

      <button
        type="button"
        onClick={readSheet}
        disabled={reading || confirming || !ready}
        className="min-h-12 w-full rounded-full border border-rival-red px-4 text-sm font-bold text-rival-red disabled:opacity-50"
      >
        {reading ? "Reading the sheet…" : preview ? "Read the sheet again" : "Read the sheet"}
      </button>

      {message && (
        <p
          role={message.tone === "error" ? "alert" : "status"}
          className={`rounded-xl p-3 text-sm ${message.tone === "error" ? "bg-rival-red/10 text-rival-red" : "bg-emerald-500/10 text-emerald-400"}`}
        >
          {message.text}
        </p>
      )}

      {preview && <Preview preview={preview} onConfirm={confirm} busy={confirming} />}

      {!status.loading && !status.error && (
        <HistoryCard history={status.history} storage={status.storage} onUndo={undo} undoingId={undoingId} />
      )}
    </div>
  );
}
