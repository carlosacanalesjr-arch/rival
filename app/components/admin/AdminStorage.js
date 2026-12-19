"use client";

import { useEffect, useState } from "react";
import { authFetch } from "@/app/lib/authFetch";
import { DELETE_NOTICE_DAYS } from "@/app/lib/videoRetention";

// /admin/storage: how much storage is used (total, and by type: videos, photos, program images)
// and the challenge video retention setting (app/lib/videoRetention.js).

const BUCKET_LABELS = {
  "challenge-videos": "Challenge result videos",
  "lift-videos": "Lift analyzer videos",
  stories: "Stories",
  avatars: "Profile photos",
  "program-images": "Program images",
  "challenge-images": "Challenge images",
  "event-media": "Event media",
  "pilates-media": "Pilates media",
  "shop-media": "Shop media",
};

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const n = bytes / 1024 ** i;
  return `${n >= 100 || i === 0 ? Math.round(n) : n.toFixed(1)} ${units[i]}`;
}

// The rows -> { total, groups: [{ key, label, files, bytes }] }.
export function groupUsage(buckets, redisPhotos) {
  const groups = {
    videos: { key: "videos", label: "Videos", files: 0, bytes: 0 },
    photos: { key: "photos", label: "Photos", files: 0, bytes: 0 },
    program: { key: "program", label: "Program images", files: 0, bytes: 0 },
    other: { key: "other", label: "Other files", files: 0, bytes: 0 },
  };
  for (const r of buckets || []) {
    const g = r.bucket === "program-images" ? groups.program : r.kind === "video" ? groups.videos : r.kind === "image" ? groups.photos : groups.other;
    g.files += r.files;
    g.bytes += r.bytes;
  }
  if (redisPhotos) {
    groups.photos.files += redisPhotos.files;
    groups.photos.bytes += redisPhotos.bytes;
  }
  const list = Object.values(groups).filter((g) => g.key !== "other" || g.files > 0);
  return { total: list.reduce((n, g) => n + g.bytes, 0), groups: list };
}

function UsageBar({ groups, total }) {
  const colors = { videos: "bg-rival-red", photos: "bg-sky-500", program: "bg-amber-500", other: "bg-muted-3" };
  return (
    <div className="mt-3 flex h-2.5 w-full overflow-hidden rounded-full bg-surface-raised" aria-hidden="true">
      {groups.map((g) =>
        total > 0 && g.bytes > 0 ? <span key={g.key} className={colors[g.key]} style={{ width: `${(g.bytes / total) * 100}%` }} /> : null
      )}
    </div>
  );
}

export default function AdminStorage() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [days, setDays] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(null);
  const [running, setRunning] = useState(false);
  const [runResult, setRunResult] = useState(null);
  const [reloads, setReloads] = useState(0);

  useEffect(() => {
    let cancelled = false;
    authFetch("/api/admin/storage")
      .then((res) => res.json().then((body) => ({ ok: res.ok, body })))
      .then(({ ok, body }) => {
        if (cancelled) return;
        if (!ok) throw new Error(body.error || "Couldn't load storage usage.");
        setData(body);
        setDays(String(body.retention.days));
        setError(null);
      })
      .catch((err) => !cancelled && setError(err.message));
    return () => {
      cancelled = true;
    };
  }, [reloads]);

  const saveDays = async (e) => {
    e.preventDefault();
    setSaving(true);
    setSaved(null);
    try {
      const res = await authFetch("/api/admin/storage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ retentionDays: Number(days) }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Couldn't save.");
      setSaved({ ok: true, text: `Saved: videos are kept ${body.days} days after results are final.` });
      setReloads((n) => n + 1);
    } catch (err) {
      setSaved({ ok: false, text: err.message });
    } finally {
      setSaving(false);
    }
  };

  const runNow = async () => {
    setRunning(true);
    setRunResult(null);
    try {
      const res = await authFetch("/api/cron/video-retention", { method: "POST" });
      const body = await res.json().catch(() => ({}));
      setRunResult(
        res.ok
          ? { ok: true, text: `Checked ${body.checked} · notices sent ${body.noticed} · deleted ${body.deleted} · held ${body.held}${body.errors ? ` · ${body.errors} errors` : ""}` }
          : { ok: false, text: body.error || "The run failed." }
      );
      setReloads((n) => n + 1);
    } catch {
      setRunResult({ ok: false, text: "The run failed." });
    } finally {
      setRunning(false);
    }
  };

  if (error) return <p className="text-sm text-rival-red">{error}</p>;
  if (!data) return <p className="text-sm text-muted-2">Loading storage…</p>;

  const { total, groups } = groupUsage(data.buckets, data.redisPhotos);
  const r = data.retention;
  const sortedBuckets = [...(data.buckets || [])].sort((a, b) => b.bytes - a.bytes);

  return (
    <div className="space-y-6">
      <section>
        <h1 className="text-lg font-extrabold text-foreground">Storage</h1>
        {data.migrationNeeded ? (
          <p className="mt-2 rounded-xl border border-amber-400/40 bg-amber-400/10 p-3 text-xs text-foreground">
            Run supabase/migrations/20270103000000_deka_video_retention.sql in Supabase to see file storage. Until then only the
            challenge proof photos (kept in Redis) are counted.
          </p>
        ) : (
          data.buckets === null && <p className="mt-2 text-xs text-rival-red">Couldn&apos;t read file storage right now.</p>
        )}
        <div className="mt-3 rounded-2xl border border-border-subtle bg-surface p-4" data-testid="storage-total">
          <p className="text-label uppercase text-muted-2">Total used</p>
          <p className="mt-1 text-2xl font-extrabold text-foreground">{formatBytes(total)}</p>
          <UsageBar groups={groups} total={total} />
          <ul className="mt-3 divide-y divide-border-subtle text-sm">
            {groups.map((g) => (
              <li key={g.key} className="flex items-center justify-between py-2">
                <span className="text-foreground-secondary">{g.label}</span>
                <span className="text-right">
                  <span className="font-semibold text-foreground">{formatBytes(g.bytes)}</span>
                  <span className="ml-2 text-meta text-muted-2">{g.files.toLocaleString()} files</span>
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-meta text-muted-3">
            Photos include challenge proof photos kept in Redis{data.redisPhotos ? ` (${data.redisPhotos.files.toLocaleString()}, ${formatBytes(data.redisPhotos.bytes)})` : ""}.
          </p>
        </div>
        {sortedBuckets.length > 0 && (
          <details className="mt-3 rounded-2xl border border-border-subtle bg-surface p-4 text-sm">
            <summary className="cursor-pointer font-semibold text-foreground">By bucket</summary>
            <ul className="mt-2 divide-y divide-border-subtle">
              {sortedBuckets.map((b) => (
                <li key={`${b.bucket}:${b.kind}`} className="flex items-center justify-between py-1.5 text-xs">
                  <span className="text-muted">
                    {BUCKET_LABELS[b.bucket] || b.bucket} <span className="text-muted-3">· {b.kind}</span>
                  </span>
                  <span className="text-foreground">
                    {formatBytes(b.bytes)} <span className="text-muted-3">· {b.files.toLocaleString()}</span>
                  </span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>

      <section className="rounded-2xl border border-border-subtle bg-surface p-4">
        <h2 className="text-sm font-bold text-foreground">Challenge video retention</h2>
        <p className="mt-1 text-xs text-muted">
          Result videos are deleted this many days after a challenge&apos;s results are final (dispute and appeal windows closed). Videos
          in an open dispute, appeal, flag or review are kept until it&apos;s resolved. Members are told {DELETE_NOTICE_DAYS} days before,
          with a download button. Results, points, badges and photos are kept.
        </p>
        <form onSubmit={saveDays} className="mt-3 flex items-end gap-2">
          <label className="flex-1 text-xs font-medium text-muted">
            Days to keep videos
            <input
              type="number"
              min={r.min}
              max={r.max}
              value={days}
              onChange={(e) => setDays(e.target.value)}
              className="mt-1 w-full rounded-xl border border-border-subtle bg-background px-3 py-2 text-sm text-foreground focus:border-rival-red focus:outline-none"
            />
          </label>
          <button type="submit" disabled={saving} className="btn btn-primary">
            {saving ? "Saving…" : "Save"}
          </button>
        </form>
        {saved && <p className={`mt-2 text-xs ${saved.ok ? "text-emerald-400" : "text-rival-red"}`}>{saved.text}</p>}

        <div className="mt-4 space-y-1 text-xs text-muted">
          <p>
            Hourly job (pg_cron):{" "}
            {r.lastRun ? `last ran ${new Date(r.lastRun.at).toLocaleString()} · deleted ${r.lastRun.deleted}, notices ${r.lastRun.noticed}, held ${r.lastRun.held}` : "hasn't run yet"}
          </p>
          {!r.serviceRoleConfigured && <p className="text-amber-400">SUPABASE_SERVICE_ROLE_KEY isn&apos;t set in Vercel: the job can&apos;t delete videos.</p>}
          {!r.cronSecretConfigured && <p className="text-amber-400">VIDEO_RETENTION_SECRET isn&apos;t set in Vercel: pg_cron can&apos;t call the job.</p>}
        </div>
        <button type="button" onClick={runNow} disabled={running} className="btn btn-secondary mt-3 w-full">
          {running ? "Running…" : "Run the retention job now"}
        </button>
        {runResult && <p className={`mt-2 text-xs ${runResult.ok ? "text-muted" : "text-rival-red"}`}>{runResult.text}</p>}
      </section>
    </div>
  );
}
