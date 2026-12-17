"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { authFetch } from "@/app/lib/authFetch";
import { usePrograms } from "@/app/lib/ProgramsContext";
import { clearLocalDayEdits } from "@/app/lib/ExerciseContentContext";
import { MAX_CSV_BYTES } from "@/app/lib/programUpload";

// Admin > Upload: upload program workouts as a CSV file. Choosing a file shows what would be added,
// changed or removed, and any errors by row; nothing changes until Confirm. Every confirmed upload
// is logged, and the latest one can be undone. Members' enrollment and progress are never touched
// (app/lib/programUpload.js). The per-program editor in Admin > Programs stays for one-off edits.

const TEMPLATE_URL = "/templates/program-workouts-template.csv";

const formatWhen = (iso) =>
  new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
// "Beginner~Police" (level + agency focus) shows as "Beginner · Police".
const levelText = (levelKey) => (levelKey && levelKey !== "flat" ? ` · ${levelKey.split("~").join(" · ")}` : "");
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

function HowTo() {
  const [open, setOpen] = useState(false);
  return (
    <Card
      title="How it works"
      right={
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="text-xs font-semibold text-rival-red">
          {open ? "Hide" : "Show"}
        </button>
      }
    >
      <a href={TEMPLATE_URL} download className="text-sm font-bold text-rival-red">
        Download the template (CSV)
      </a>
      <p className="mt-1 text-[11px] text-muted-2">
        Open it in Google Sheets, Excel or Numbers, edit, then save or download it as CSV. It holds the full HYROX Beginner program as an example.
      </p>
      {open && (
        <ul className="mt-3 list-disc space-y-1.5 pl-4 text-xs text-foreground-secondary">
          <li>One row per exercise. Any number of programs in one file.</li>
          <li>
            <b>Required:</b> program (its name or id, as in Admin &gt; Programs), week (1, 2, 3…), day (1–7) and exercise.
          </li>
          <li>
            <b>level:</b> blank for HYROX and for workouts shared by every level. Fill it in (Beginner, Intermediate, Advanced; Test-Ready for Public Safety Prep) to give one level its own workouts. Required for Fire Department Prep. Same levels as Admin &gt; Programs, where each level can also be edited by hand.
          </li>
          <li>
            <b>agency_focus:</b> Law Enforcement Prep only, optional (Police, DPS Trooper, Border Patrol). With a level, gives that level + agency its own workouts; blank = the level&apos;s workouts, which every agency uses unless it has its own.
          </li>
          <li>
            <b>order</b> sets the exercise order within a day (blank keeps the file&apos;s order). <b>sets</b> is a whole number; reps, time/distance and rest are free text (8-10, 250m, 90 sec).
          </li>
          <li>
            <b>todays_focus</b> (the day&apos;s title) and <b>equipment</b> (comma separated) go on the day&apos;s first row. <b>month/phase</b> (e.g. Month 1: Base) groups the weeks.
          </li>
          <li>
            <b>video_url</b> and <b>image_url</b> must be full links (https://…).
          </li>
          <li>
            Optional extra columns: <b>section</b> (warm-up, main or cooldown; blank is main) and <b>intensity</b>.
          </li>
          <li>
            A program in the file gets exactly the weeks and days in the file: anything missing is shown as removed. Programs not in the file are left alone.
          </li>
          <li>Members keep their enrollment and every day they&apos;ve checked off. Keep a day&apos;s week and day numbers when you edit it.</li>
          <li>Pilates classes are edited in Admin &gt; Pilates.</li>
        </ul>
      )}
    </Card>
  );
}

function ErrorList({ items, tone }) {
  return (
    <ul className="space-y-1">
      {items.map((it, i) => (
        <li key={i} className={`text-xs ${tone}`}>
          <span className="font-semibold">Row {it.row}</span>
          {it.tab && it.tab !== "File" ? <span className="text-muted-2"> · {it.tab}</span> : null}: {it.message}
        </li>
      ))}
    </ul>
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
  const blocked = preview.programs.filter((t) => t.status === "errors" && t.programId);
  const canConfirm = preview.changes.length > 0 && preview.storage !== "unavailable";

  return (
    <div className="space-y-4">
      <Card title={`Preview${preview.fileName ? ` · ${preview.fileName}` : ""}`}>
        <p className="text-sm text-foreground">
          {preview.changes.length === 0
            ? "Nothing to change: the app already matches this file."
            : `${plural(preview.changes.length, "program")} will change: ${totals.added} days added, ${totals.changed} changed, ${totals.removed} removed.`}
        </p>
        <p className="mt-1 text-[11px] text-muted-2">
          Members keep their enrollment and every day they&apos;ve checked off. Nothing changes until you tap Confirm.
        </p>
        {blocked.length > 0 && (
          <p className="mt-2 text-xs font-semibold text-rival-red">
            Not uploaded until its errors are fixed: {blocked.map((t) => t.title).join(", ")}.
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
          <ErrorList items={preview.errors} tone="text-rival-red" />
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
          <p className="mb-2 text-[11px] text-muted-2">These don&apos;t stop the upload.</p>
          <ErrorList items={preview.warnings} tone="text-amber-500" />
        </Card>
      )}

      {(preview.unchanged.length > 0 || preview.notInFile.length > 0) && (
        <Card title="Left as they are">
          <ul className="space-y-1 text-xs text-muted">
            {preview.unchanged.map((u) => (
              <li key={`u-${u.programId}|${u.levelKey}`}>
                {u.programTitle}
                {levelText(u.levelKey)}: no changes
              </li>
            ))}
            {preview.notInFile.map((u) => (
              <li key={`n-${u.programId}|${u.levelKey}`}>
                {u.programTitle}
                {levelText(u.levelKey)}: not in this file, keeps its last uploaded workouts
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
    <Card title="Change log (uploads and Admin > Programs edits)">
      {storage === "unavailable" ? (
        <p className="text-xs text-muted-2">The log starts once the program_sheet_sync migration is run in Supabase.</p>
      ) : storage === "error" ? (
        <p className="text-xs text-rival-red">Couldn&apos;t load the log.</p>
      ) : history.length === 0 ? (
        <p className="text-xs text-muted-2">No uploads yet.</p>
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
                    <p className="break-all text-[11px] text-muted-2">
                      {h.created_by_email || "Admin"}
                      {h.file_name ? ` · ${h.file_name}` : ""}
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
                      {levelText(p.level)}: +{p.added} ~{p.changed} −{p.removed}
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

export default function AdminProgramUpload() {
  const { reloadUploadedContent } = usePrograms();
  const inputRef = useRef(null);
  const [status, setStatus] = useState({ loading: true, storage: "ok", history: [], error: null });
  const [file, setFile] = useState(null); // { name, csv }
  const [preview, setPreview] = useState(null);
  const [checking, setChecking] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [undoingId, setUndoingId] = useState(null);
  const [message, setMessage] = useState(null); // { tone: "error" | "ok", text }

  const loadStatus = useCallback(() => {
    return authFetch("/api/admin/program-upload")
      .then((res) => res.json().then((body) => ({ res, body })))
      .then(({ res, body }) => {
        if (!res.ok) throw new Error(body.error || "Couldn't load");
        setStatus({ loading: false, storage: body.storage, history: body.history, error: null });
      })
      .catch((err) => setStatus((s) => ({ ...s, loading: false, error: err.message })));
  }, []);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  const post = async (payload) => {
    const res = await authFetch("/api/admin/program-upload", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const body = await res.json().catch(() => ({}));
    return { res, body };
  };

  const check = async (next) => {
    setChecking(true);
    setMessage(null);
    setPreview(null);
    try {
      const { res, body } = await post({ action: "preview", csv: next.csv, fileName: next.name });
      if (!res.ok) setMessage({ tone: "error", text: body.error || "Couldn't check the file." });
      else if (body.fileError) setMessage({ tone: "error", text: body.fileError });
      else setPreview(body);
    } catch {
      setMessage({ tone: "error", text: "Couldn't reach the server. Check your connection." });
    }
    setChecking(false);
  };

  const onFile = async (e) => {
    const picked = e.target.files?.[0];
    e.target.value = ""; // so choosing the same file again (after editing it) works
    if (!picked) return;
    if (!/\.csv$/i.test(picked.name) && picked.type !== "text/csv") {
      setMessage({ tone: "error", text: "Choose a .csv file. In Google Sheets: File > Download > CSV. In Excel or Numbers: Save as / Export > CSV." });
      return;
    }
    if (picked.size > MAX_CSV_BYTES) {
      setMessage({ tone: "error", text: "The file is too big (2 MB at most). Split it into a few files." });
      return;
    }
    const next = { name: picked.name, csv: await picked.text() };
    setFile(next);
    check(next);
  };

  const confirm = async () => {
    if (!preview?.planHash || !file) return;
    setConfirming(true);
    setMessage(null);
    try {
      const { res, body } = await post({ action: "confirm", csv: file.csv, fileName: file.name, planHash: preview.planHash });
      if (!res.ok) {
        if (body.preview) setPreview(body.preview);
        setMessage({ tone: "error", text: body.error || "Couldn't save the upload. Nothing was changed." });
      } else {
        const cleared = clearLocalDayEdits(preview.changes.map((c) => c.programId));
        const t = body.summary?.totals || { added: 0, changed: 0, removed: 0 };
        setMessage({
          tone: "ok",
          text: `Uploaded: ${t.added} days added, ${t.changed} changed, ${t.removed} removed.${
            cleared ? ` Cleared ${plural(cleared, "older day edit")} saved on this device.` : ""
          }`,
        });
        setPreview(null);
        setFile(null);
        await Promise.all([reloadUploadedContent(), loadStatus()]);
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
      if (!res.ok) setMessage({ tone: "error", text: body.error || "Couldn't undo the upload." });
      else {
        setMessage({ tone: "ok", text: "Undone: the workouts from before that upload are back." });
        setPreview(null);
        await Promise.all([reloadUploadedContent(), loadStatus()]);
      }
    } catch {
      setMessage({ tone: "error", text: "Couldn't reach the server. Check your connection." });
    }
    setUndoingId(null);
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-extrabold text-foreground">Upload workouts (CSV)</h1>
        <p className="mt-1 text-sm text-muted-2">
          Update program workouts from a CSV file. You&apos;ll see every change first, and nothing changes until you confirm.
        </p>
      </div>

      <HowTo />

      <input ref={inputRef} type="file" accept=".csv,text/csv" className="hidden" onChange={onFile} aria-label="CSV file" />
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={checking || confirming}
        className="min-h-12 w-full rounded-full border border-rival-red px-4 text-sm font-bold text-rival-red disabled:opacity-50"
      >
        {checking ? "Checking the file…" : file ? "Choose another file" : "Choose a CSV file"}
      </button>
      {file && preview && (
        <button
          type="button"
          onClick={() => check(file)}
          disabled={checking || confirming}
          className="-mt-2 w-full text-center text-xs font-semibold text-muted hover:text-foreground"
        >
          Check {file.name} again
        </button>
      )}

      {message && (
        <p
          role={message.tone === "error" ? "alert" : "status"}
          className={`rounded-xl p-3 text-sm ${message.tone === "error" ? "bg-rival-red/10 text-rival-red" : "bg-emerald-500/10 text-emerald-400"}`}
        >
          {message.text}
        </p>
      )}

      {preview && <Preview preview={preview} onConfirm={confirm} busy={confirming} />}

      {status.loading ? (
        <p className="text-sm text-muted-2">Loading…</p>
      ) : status.error ? (
        <p className="text-sm text-rival-red">Couldn&apos;t load the upload log: {status.error}</p>
      ) : (
        <HistoryCard history={status.history} storage={status.storage} onUndo={undo} undoingId={undoingId} />
      )}
    </div>
  );
}
