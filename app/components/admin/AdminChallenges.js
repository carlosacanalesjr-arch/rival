"use client";

import { useEffect, useMemo, useState } from "react";
import { authFetch } from "@/app/lib/authFetch";
import { CHALLENGE_CATEGORIES } from "@/app/lib/challengeCategories";
import {
  blankDef,
  breakingChanges,
  buildCustomChallenges,
  CUSTOM_TYPES,
  CUSTOM_UNITS,
  MAX_TIERS,
  normalizeDef,
  PROOF_TYPES,
  proofOptions,
  VISIBILITIES,
} from "@/app/lib/customChallenges";
import { setPreviewSport } from "@/app/lib/challengeRegistry";
import { centralInputToMs } from "@/app/lib/challengeTimeZone";
import { MAX_REP_MOVEMENTS, MAX_VIDEO_SECONDS, trainingProgress, TRAINING_KIND } from "@/app/lib/strengthChallenges";
import { MAX_PINS, pinKey } from "@/app/lib/challengeLayout";
import { guideKey } from "@/app/lib/guideVideos";
import { uploadChallengeImage } from "@/app/lib/challengeImages";
import ImageCropper from "@/app/components/shop/ImageCropper";
import ChallengeDetail from "@/app/components/ChallengeDetail";
import { DEKA_MOVEMENTS, equipmentFields } from "@/app/lib/dekaTests";
import { ChallengeCard } from "@/app/components/ChallengesScreen";
import { HOME_SPORT_CATEGORIES, HOME_SPORTS } from "@/app/lib/homeSports";

// Admin > Challenges (/admin/challenges): build custom challenges, manage every challenge (custom
// and the automatic weekly/monthly ones) and edit the automatic templates. Everything is saved by
// /api/admin/challenges, which checks the account is the admin and refuses changes that would
// break a challenge members already joined unless the admin confirms them.

const inputCls =
  "w-full rounded-lg border border-border-subtle bg-background px-2.5 py-2 text-sm text-foreground placeholder:text-muted-3 focus:border-rival-red focus:outline-none";
const labelCls = "text-[10px] font-bold uppercase tracking-wide text-muted-2";
const smallBtn =
  "rounded-full border border-border-subtle bg-surface-raised px-3 py-1 text-[11px] font-bold text-foreground hover:border-border-strong disabled:opacity-50";

const STATUS_LABELS = {
  draft: "Draft",
  scheduled: "Scheduled",
  upcoming: "Upcoming",
  live: "Live",
  paused: "Paused",
  hidden: "Hidden",
  ended: "Ended",
  invalid: "Needs fixing",
};
const STATUS_TONES = {
  draft: "bg-surface-raised text-muted",
  scheduled: "bg-sky-500/15 text-sky-300",
  upcoming: "bg-sky-500/15 text-sky-300",
  live: "bg-emerald-500/15 text-emerald-400",
  paused: "bg-amber-500/15 text-amber-400",
  hidden: "bg-amber-500/15 text-amber-400",
  ended: "bg-surface-raised text-muted-2",
  invalid: "bg-rival-red/15 text-rival-red",
};
const TYPE_LABELS = Object.fromEntries(CUSTOM_TYPES.map((t) => [t.id, t.label]));
const SOURCE_LABELS = { weekly: "Weekly (auto)", monthly: "Monthly (auto)", seed: "Built-in" };

const dayFmt = (ms) =>
  Number.isFinite(ms)
    ? new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Chicago" })
    : "—";

async function api(body) {
  try {
    const res = await authFetch("/api/admin/challenges", {
      method: body ? "POST" : "GET",
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: { error: "Couldn't reach the server. Check your connection." } };
  }
}

// Sends a change; if the server says it affects members already in, asks first and sends it again
// with confirmBreaking. Returns { ok, error }.
async function sendWithConfirm(body) {
  const first = await api(body);
  if (first.ok) return { ok: true, data: first.data };
  if (first.status === 409 && first.data.needsConfirm) {
    const who = first.data.participants
      ? `${first.data.participants} member${first.data.participants === 1 ? " has" : "s have"} already joined.`
      : "Members have already joined.";
    const lines = (first.data.breaking || []).map((b) => `• ${b}`).join("\n");
    if (!window.confirm(`${who}\n\n${lines}\n\nSave anyway?`)) return { ok: false, cancelled: true };
    const second = await api({ ...body, confirmBreaking: true });
    return second.ok ? { ok: true, data: second.data } : { ok: false, error: second.data.error };
  }
  return { ok: false, error: first.data.error || "Something went wrong." };
}

function StatusPill({ status }) {
  return (
    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${STATUS_TONES[status] || STATUS_TONES.draft}`}>
      {STATUS_LABELS[status] || status}
    </span>
  );
}

// ---------------------------------------------------------------------------------------------
// Preview: the challenge as members will see it
// ---------------------------------------------------------------------------------------------
const PREVIEW_ID = "cc-preview00";

function previewChallenge(clean, now) {
  const built = buildCustomChallenges({ id: PREVIEW_ID, def: clean, visibility: clean.visibility });
  if (Array.isArray(built) || !built.challenges.length) return null;
  for (const [key, sport] of built.sports) setPreviewSport(key, sport);
  return built.challenges.map((c) => ({
    ...c,
    joined: false,
    myResult: null,
    disqualified: false,
    participants: 0,
    ended: now >= c.endsAt,
    open: now >= c.startsAt && now < c.endsAt,
    upcoming: now < c.startsAt,
    joinable: now < c.joinClosesAt,
    progress: 0,
    completed: false,
    trainingProgress: c.kind === TRAINING_KIND ? trainingProgress(c, []) : null,
  }));
}

function Preview({ clean, now }) {
  const [which, setWhich] = useState(0);
  const [view, setView] = useState("card");
  const list = useMemo(() => previewChallenge(clean, now), [clean, now]);
  if (!list) {
    return <p className="rounded-xl border border-dashed border-border-subtle p-4 text-center text-meta text-muted-2">Set the dates to see a preview.</p>;
  }
  const challenge = list[Math.min(which, list.length - 1)];
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        {["card", "page"].map((v) => (
          <button key={v} type="button" onClick={() => setView(v)} className={`${smallBtn} ${view === v ? "border-rival-red text-rival-red" : ""}`}>
            {v === "card" ? "Card" : "Challenge page"}
          </button>
        ))}
        {list.length > 1 && (
          <select value={which} onChange={(e) => setWhich(Number(e.target.value))} className="ml-auto rounded-lg border border-border-subtle bg-background px-2 py-1 text-xs text-foreground">
            {list.map((c, i) => (
              <option key={c.id} value={i}>
                {c.tierLabel}
              </option>
            ))}
          </select>
        )}
      </div>
      <div className="mt-3 overflow-hidden rounded-2xl border border-border-subtle">
        {view === "card" ? (
          <div className="flex justify-center bg-background p-4">
            <ChallengeCard challenge={challenge} onOpen={() => setView("page")} preview />
          </div>
        ) : (
          <div className="max-h-[70vh] overflow-y-auto">
            <ChallengeDetail key={challenge.id} preview={challenge} />
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Builder
// ---------------------------------------------------------------------------------------------
function Toggle({ label, hint, checked, onChange, disabled }) {
  return (
    <label className={`flex items-start gap-2 ${disabled ? "opacity-50" : ""}`}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 accent-rival-red" />
      <span>
        <span className="text-sm text-foreground">{label}</span>
        {hint && <span className="block text-[11px] text-muted-2">{hint}</span>}
      </span>
    </label>
  );
}

const tiersToText = (tiers) => (tiers || []).join(", ");
const textToTiers = (text) =>
  String(text || "")
    .split(/[,\s]+/)
    .map((x) => Number(x.replace(/[^\d.]/g, "")))
    .filter((x) => Number.isFinite(x) && x > 0);

function Builder({ editing, now, onSaved, onCancel }) {
  const [def, setDef] = useState(editing.def);
  const [tierText, setTierText] = useState(tiersToText(editing.def.tiers?.length ? editing.def.tiers : []));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const [imageBusy, setImageBusy] = useState(false);
  const set = (patch) => {
    setDef((d) => ({ ...d, ...patch }));
    setMessage(null);
  };
  const raw = useMemo(() => ({ ...def, tiers: def.type === "goal" ? textToTiers(tierText) : [] }), [def, tierText]);
  const { def: clean, errors } = useMemo(() => normalizeDef(raw), [raw]);
  const breaking = editing.id && editing.participants > 0 ? breakingChanges(editing.original, clean) : [];
  const proofs = proofOptions(def.type);
  const unit = CUSTOM_UNITS.find((u) => u.id === def.unit) || CUSTOM_UNITS[0];

  async function onCropped(blob, _previewUrl, { original, crop }) {
    setImageBusy(true);
    setMessage(null);
    try {
      const url = await uploadChallengeImage(blob);
      let originalUrl = original ? null : def.image?.originalUrl || null;
      if (original) originalUrl = await uploadChallengeImage(original, "-original").catch(() => null);
      set({ image: { url, originalUrl, crop } });
    } catch (err) {
      setMessage({ error: err.message });
    }
    setImageBusy(false);
  }

  async function save() {
    if (errors.length) return setMessage({ error: errors[0] });
    setBusy(true);
    const result = await sendWithConfirm({ action: "save", id: editing.id || undefined, def: clean });
    setBusy(false);
    if (result.cancelled) return;
    if (!result.ok) return setMessage({ error: result.error });
    onSaved(result.data.id, clean.visibility);
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-bold text-foreground">{editing.id ? "Edit challenge" : "New challenge"}</h2>
        <button type="button" onClick={onCancel} className="text-xs font-semibold text-muted hover:text-foreground">
          Back to list
        </button>
      </div>

      {editing.id && editing.participants > 0 && (
        <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] font-semibold text-amber-400">
          {editing.participants} member{editing.participants === 1 ? " has" : "s have"} joined. Changing the type or removing a tier
          someone is in isn&apos;t allowed; other changes that affect them ask you first.
        </p>
      )}

      <section className="space-y-3">
        <div>
          <p className={labelCls}>Name</p>
          <input className={inputCls} value={def.title} maxLength={80} onChange={(e) => set({ title: e.target.value })} placeholder="e.g. Spring 100-Mile Run" />
        </div>
        <div>
          <p className={labelCls}>Short summary (card)</p>
          <input className={inputCls} value={def.summary} maxLength={200} onChange={(e) => set({ summary: e.target.value })} placeholder="One line. Leave blank to use the description's first sentence." />
        </div>
        <div>
          <p className={labelCls}>Description</p>
          <textarea className={`${inputCls} min-h-24`} value={def.description} maxLength={2000} onChange={(e) => set({ description: e.target.value })} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <p className={labelCls}>Category</p>
            <select className={inputCls} value={def.category} onChange={(e) => set({ category: e.target.value })}>
              {CHALLENGE_CATEGORIES.map((c) => (
                <option key={c.name} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          {def.type === "goal" && (
            <div>
              <p className={labelCls}>Activity (optional)</p>
              <input className={inputCls} value={def.activity} maxLength={30} onChange={(e) => set({ activity: e.target.value })} placeholder="e.g. Run, Row" />
            </div>
          )}
        </div>
        <div>
          <p className={labelCls}>Image</p>
          {def.image?.url && (
            <div className="mt-1.5 flex items-start gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element -- uploaded image preview */}
              <img src={def.image.url} alt="" className="aspect-[1200/630] w-40 rounded-lg border border-border-subtle object-cover" />
              <button type="button" onClick={() => set({ image: null })} className="text-xs font-semibold text-muted hover:text-rival-red">
                Remove
              </button>
            </div>
          )}
          <div className="mt-2">
            <ImageCropper
              outputWidth={1200}
              outputHeight={630}
              label="Image"
              onCropped={onCropped}
              adjust={def.image?.url ? { source: def.image.originalUrl || def.image.url, crop: def.image.crop } : undefined}
            />
          </div>
          {imageBusy && <p className="mt-1 text-[11px] text-muted-2">Uploading…</p>}
        </div>
      </section>

      <section className="space-y-3">
        <p className={labelCls}>Type</p>
        <div className="space-y-2">
          {CUSTOM_TYPES.map((t) => (
            <label key={t.id} className="flex items-start gap-2">
              <input
                type="radio"
                name="cc-type"
                checked={def.type === t.id}
                disabled={Boolean(t.comingSoon || (editing.id && editing.participants > 0 && editing.original?.type !== t.id))}
                onChange={() => {
                  const allowed = proofOptions(t.id);
                  set({ type: t.id, proof: { ...def.proof, type: allowed.includes(def.proof?.type) ? def.proof.type : allowed[0] } });
                }}
                className="mt-1 accent-rival-red"
              />
              <span>
                <span className="text-sm text-foreground">{t.label}</span>
                <span className="block text-[11px] text-muted-2">{t.hint}</span>
              </span>
            </label>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <p className={labelCls}>Unit</p>
            <select className={inputCls} value={def.unit} onChange={(e) => set({ unit: e.target.value })}>
              {CUSTOM_UNITS.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.label}
                </option>
              ))}
            </select>
          </div>
          {def.type !== "max_effort" && (
            <div>
              <p className={labelCls}>
                {def.type === "time_trial" ? "Distance timed (optional)" : def.type === "goal" && tierText.trim() ? "Goal (or lowest tier)" : "Goal"}
              </p>
              <input
                className={inputCls}
                inputMode="decimal"
                value={def.goal ?? ""}
                onChange={(e) => set({ goal: e.target.value })}
                placeholder={`in ${unit.word}`}
              />
            </div>
          )}
          {def.type === "max_effort" && (
            <div>
              <p className={labelCls}>Time limit (seconds, up to {MAX_VIDEO_SECONDS})</p>
              <input className={inputCls} inputMode="numeric" value={def.timeLimitSeconds ?? ""} onChange={(e) => set({ timeLimitSeconds: e.target.value })} />
            </div>
          )}
        </div>
        {def.type === "goal" && (
          <div>
            <p className={labelCls}>Tiers (optional)</p>
            <input
              className={inputCls}
              value={tierText}
              onChange={(e) => {
                setTierText(e.target.value);
                setMessage(null);
              }}
              placeholder={`e.g. 20, 30, 40 (up to ${MAX_TIERS})`}
            />
            <p className="mt-1 text-[11px] text-muted-2">
              Each tier is its own challenge and leaderboard; members pick one (and can switch until it starts).
            </p>
          </div>
        )}
      </section>

      <section className="space-y-3">
        <p className={labelCls}>Dates (Central time)</p>
        <div className="grid grid-cols-2 gap-3">
          <label>
            <span className="text-[11px] text-muted-2">Starts</span>
            <input type="datetime-local" className={inputCls} value={def.startsAt} onChange={(e) => set({ startsAt: e.target.value })} />
          </label>
          <label>
            <span className="text-[11px] text-muted-2">Ends</span>
            <input type="datetime-local" className={inputCls} value={def.endsAt} onChange={(e) => set({ endsAt: e.target.value })} />
          </label>
          <label className="col-span-2">
            <span className="text-[11px] text-muted-2">Join deadline (blank = when it starts)</span>
            <input type="datetime-local" className={inputCls} value={def.joinDeadline} onChange={(e) => set({ joinDeadline: e.target.value })} />
          </label>
        </div>
      </section>

      <section className="space-y-3">
        <p className={labelCls}>Proof</p>
        <div className="flex flex-wrap gap-3">
          {PROOF_TYPES.filter((p) => proofs.includes(p.id)).map((p) => (
            <label key={p.id} className="flex items-center gap-1.5 text-sm text-foreground">
              <input
                type="radio"
                name="cc-proof"
                checked={def.proof?.type === p.id}
                onChange={() => set({ proof: { ...def.proof, type: p.id, maxSeconds: def.proof?.maxSeconds || 60 } })}
                className="accent-rival-red"
              />
              {p.label}
            </label>
          ))}
        </div>
        {def.proof?.type === "video" && (
          <label className="block">
            <span className="text-[11px] text-muted-2">Max video length (seconds, up to {MAX_VIDEO_SECONDS})</span>
            <input
              className={inputCls}
              inputMode="numeric"
              value={def.proof.maxSeconds ?? ""}
              onChange={(e) => set({ proof: { ...def.proof, maxSeconds: e.target.value } })}
            />
          </label>
        )}
      </section>

      <section className="space-y-2.5">
        <p className={labelCls}>Points and review</p>
        <Toggle label="Points" hint="Finishing earns points (pending until they finish)." checked={clean.points} disabled={def.type === "training"} onChange={(v) => set({ points: v })} />
        <Toggle label="Placement bonuses" hint="Top 3 earn bonus points when it ends." checked={clean.placements} disabled={!clean.points || def.type === "training"} onChange={(v) => set({ placements: v })} />
        <Toggle label="Top-3 video review" hint="An admin approves the top 3 videos before places are paid." checked={clean.reviewTop3} disabled={!clean.placements || clean.proof.type !== "video"} onChange={(v) => set({ reviewTop3: v })} />
        <Toggle label="Disputes" hint="Finishers can dispute a result in the 48 hours after it ends." checked={clean.disputes} disabled={def.type === "training"} onChange={(v) => set({ disputes: v })} />
      </section>

      <section className="space-y-3">
        <p className={labelCls}>Who can join</p>
        <div className="flex flex-wrap gap-3">
          {[
            ["everyone", "Everyone"],
            ["code", "Only members with a code"],
          ].map(([id, label]) => (
            <label key={id} className="flex items-center gap-1.5 text-sm text-foreground">
              <input type="radio" name="cc-access" checked={def.access === id} onChange={() => set({ access: id })} className="accent-rival-red" />
              {label}
            </label>
          ))}
        </div>
        {def.access === "code" && (
          <p className="text-[11px] text-muted-2">Create the join codes after saving (Manage → Codes). They work like every other code in Admin → Codes.</p>
        )}
        <label className="block">
          <span className="text-[11px] text-muted-2">Max participants (blank = no limit)</span>
          <input className={inputCls} inputMode="numeric" value={def.maxParticipants ?? ""} onChange={(e) => set({ maxParticipants: e.target.value })} />
        </label>
      </section>

      <section className="space-y-3">
        <p className={labelCls}>Visibility</p>
        <div className="space-y-1.5">
          {VISIBILITIES.map((v) => (
            <label key={v.id} className="flex items-center gap-1.5 text-sm text-foreground">
              <input type="radio" name="cc-visibility" checked={def.visibility === v.id} onChange={() => set({ visibility: v.id })} className="accent-rival-red" />
              {v.label}
            </label>
          ))}
        </div>
        {def.visibility === "scheduled" && (
          <label className="block">
            <span className="text-[11px] text-muted-2">Goes live at (Central)</span>
            <input type="datetime-local" className={inputCls} value={def.publishAt} onChange={(e) => set({ publishAt: e.target.value })} />
          </label>
        )}
      </section>

      <section>
        <p className={labelCls}>Preview</p>
        <p className="mb-2 text-[11px] text-muted-2">How members will see it. Buttons are off in the preview.</p>
        <Preview clean={clean} now={now} />
      </section>

      {breaking.length > 0 && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-400">
          <p className="font-bold">These changes affect members already in it:</p>
          <ul className="mt-1 list-disc pl-4">
            {breaking.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        </div>
      )}
      {errors.length > 0 && (
        <ul className="list-disc space-y-0.5 pl-4 text-[11px] text-muted-2">
          {errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
      {message?.error && <p className="text-xs text-rival-red">{message.error}</p>}
      <div className="flex gap-2">
        <button type="button" onClick={save} disabled={busy || imageBusy} className="btn btn-primary flex-1">
          {busy ? "Saving…" : clean.visibility === "draft" ? "Save draft" : clean.visibility === "scheduled" ? "Save and schedule" : editing.id ? "Save" : "Publish"}
        </button>
        <button type="button" onClick={onCancel} className="btn btn-secondary">
          Cancel
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Join codes for one code-only challenge
// ---------------------------------------------------------------------------------------------
function CodesPanel({ id }) {
  const [codes, setCodes] = useState(null);
  const [reload, setReload] = useState(0);
  const [form, setForm] = useState({ count: "1", code: "", maxUses: "", validUntil: "", note: "" });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);

  useEffect(() => {
    let cancelled = false;
    authFetch(`/api/admin/challenges?codes=${encodeURIComponent(id)}`)
      .then((r) => r.json())
      .then((d) => !cancelled && setCodes(d.codes || []))
      .catch(() => !cancelled && setCodes([]));
    return () => {
      cancelled = true;
    };
  }, [id, reload]);

  async function create() {
    setBusy(true);
    setMessage(null);
    const r = await api({
      action: "codes",
      id,
      count: form.count,
      code: form.code || undefined,
      fields: {
        maxUses: form.maxUses,
        validUntil: form.validUntil ? new Date(centralInputToMs(form.validUntil)).toISOString() : "",
        note: form.note,
      },
    });
    setBusy(false);
    if (!r.ok) return setMessage({ error: r.data.error });
    setMessage({ ok: `Created: ${(r.data.codes || []).join(", ")}` });
    setForm((f) => ({ ...f, code: "" }));
    setReload((n) => n + 1);
  }

  return (
    <div className="mt-3 space-y-2 rounded-xl border border-border-subtle bg-background p-3">
      <p className={labelCls}>Join codes</p>
      {codes == null ? (
        <p className="text-[11px] text-muted-2">Loading…</p>
      ) : codes.length === 0 ? (
        <p className="text-[11px] text-muted-2">No codes yet.</p>
      ) : (
        <ul className="max-h-40 space-y-1 overflow-y-auto text-[11px]">
          {codes.map((c) => (
            <li key={c.id} className="flex justify-between gap-2">
              <span className="font-mono font-bold text-foreground">{c.code}</span>
              <span className="text-muted-2">
                {c.uses}
                {c.max_uses ? ` / ${c.max_uses}` : ""} used{c.active ? "" : " · off"}
                {c.note ? ` · ${c.note}` : ""}
              </span>
            </li>
          ))}
        </ul>
      )}
      <div className="grid grid-cols-2 gap-2">
        <label>
          <span className="text-[11px] text-muted-2">How many</span>
          <input className={inputCls} inputMode="numeric" value={form.count} onChange={(e) => setForm({ ...form, count: e.target.value })} />
        </label>
        <label>
          <span className="text-[11px] text-muted-2">Or one custom code</span>
          <input className={inputCls} value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder="SPRING100" />
        </label>
        <label>
          <span className="text-[11px] text-muted-2">Uses per code (blank = any)</span>
          <input className={inputCls} inputMode="numeric" value={form.maxUses} onChange={(e) => setForm({ ...form, maxUses: e.target.value })} />
        </label>
        <label>
          <span className="text-[11px] text-muted-2">Expires (Central)</span>
          <input type="datetime-local" className={inputCls} value={form.validUntil} onChange={(e) => setForm({ ...form, validUntil: e.target.value })} />
        </label>
        <label className="col-span-2">
          <span className="text-[11px] text-muted-2">Note</span>
          <input className={inputCls} value={form.note} maxLength={200} onChange={(e) => setForm({ ...form, note: e.target.value })} />
        </label>
      </div>
      {message?.error && <p className="text-[11px] text-rival-red">{message.error}</p>}
      {message?.ok && <p className="text-[11px] text-emerald-400">{message.ok}</p>}
      <button type="button" onClick={create} disabled={busy} className={smallBtn}>
        {busy ? "Creating…" : "Create codes"}
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Manage list
// ---------------------------------------------------------------------------------------------
// A challenge's guide video (app/lib/guideVideos.js): a YouTube link members watch on its page.
// Saved for the challenge without its month, so a monthly challenge keeps it every month.
function GuideVideoField({ item, url, onSaved }) {
  const [value, setValue] = useState(url || "");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const save = async (next) => {
    setBusy(true);
    setMessage(null);
    const r = await api({ action: "guide-video", id: item.id, url: next });
    setBusy(false);
    if (!r.ok) return setMessage({ error: r.data.error || "Couldn't save." });
    const saved = r.data.guideVideos?.[guideKey(item.id)] || "";
    setValue(saved);
    onSaved(guideKey(item.id), saved);
    setMessage({ ok: saved ? "Saved. Members see it on the challenge page." : "Removed." });
  };
  return (
    <div className="mt-2 space-y-1.5 rounded-xl border border-border-subtle bg-background p-2" data-testid="guide-video-field">
      <p className="text-[11px] text-muted-2">Guide video (YouTube link, optional). It plays in YouTube&apos;s own player on the challenge page{guideKey(item.id) !== item.id ? ", every month" : ""}.</p>
      <div className="flex gap-1.5">
        <input className={inputCls} value={value} onChange={(e) => setValue(e.target.value)} placeholder="https://www.youtube.com/watch?v=…" aria-label="Guide video link" />
        <button type="button" className={smallBtn} disabled={busy || !value.trim() || value.trim() === url} onClick={() => save(value.trim())}>
          Save
        </button>
        {url && (
          <button type="button" className={smallBtn} disabled={busy} onClick={() => save("")}>
            Remove
          </button>
        )}
      </div>
      {message && <p className={`text-[11px] ${message.error ? "text-rival-red" : "text-emerald-400"}`}>{message.error || message.ok}</p>}
    </div>
  );
}

function Row({ item, onEdit, onDuplicate, onAction, busy, pinned, onPin, guideVideo, onGuideSaved }) {
  const [showCodes, setShowCodes] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const ended = item.status === "ended";
  const started = Number.isFinite(item.startsAt) && item.status !== "upcoming" && item.status !== "draft" && item.status !== "scheduled";
  return (
    <li className="rounded-2xl border border-border-subtle bg-surface p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-bold text-foreground">
            {pinned && <span className="mr-1 text-rival-red">📌</span>}
            {item.title}
          </p>
          <p className="text-[11px] text-muted-2">
            {item.category} · {item.custom ? TYPE_LABELS[item.type] || "Custom" : SOURCE_LABELS[item.source] || "Auto"} · {dayFmt(item.startsAt)} –{" "}
            {dayFmt(Number.isFinite(item.endsAt) ? item.endsAt - 1 : null)}
          </p>
          <p className="text-[11px] text-muted-2">
            {item.participants} member{item.participants === 1 ? "" : "s"}
            {item.tiers?.length > 1 ? ` · tiers ${item.tiers.map((t) => `${t.label} (${t.participants})`).join(", ")}` : ""}
            {item.endedEarly || item.endedEarlyAt ? " · ended early" : ""}
          </p>
        </div>
        <StatusPill status={item.status} />
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {item.custom && (
          <>
            <button type="button" className={smallBtn} onClick={() => onEdit(item)}>
              Edit
            </button>
            <button type="button" className={smallBtn} onClick={() => onDuplicate(item)}>
              Duplicate
            </button>
          </>
        )}
        {!ended && item.status !== "draft" && (
          <>
            <button type="button" className={smallBtn} disabled={busy} onClick={() => onPin(item)} data-testid={`pin-${item.id}`}>
              {pinned ? "Unpin" : "Pin to top"}
            </button>
            <button type="button" className={smallBtn} disabled={busy} onClick={() => onAction(item, { paused: !item.paused })}>
              {item.paused ? "Resume" : "Pause"}
            </button>
            <button type="button" className={smallBtn} disabled={busy} onClick={() => onAction(item, { hidden: !item.hidden })}>
              {item.hidden ? "Show" : "Hide"}
            </button>
          </>
        )}
        {!ended && started && (
          <button
            type="button"
            className={smallBtn}
            disabled={busy}
            onClick={() =>
              window.confirm(
                `End "${item.title}" now? It closes right away${item.participants ? ` for ${item.participants} member${item.participants === 1 ? "" : "s"}` : ""}, and places are worked out as if it ended on schedule.`,
              ) && onAction(item, { endEarly: true })
            }
          >
            End early
          </button>
        )}
        <button type="button" className={smallBtn} onClick={() => setShowGuide((v) => !v)} data-testid={`guide-${item.id}`}>
          {guideVideo ? "▶ Guide video" : "Guide video"}
        </button>
        {item.custom && item.def?.access === "code" && (
          <button type="button" className={smallBtn} onClick={() => setShowCodes((v) => !v)}>
            Codes
          </button>
        )}
        {item.custom && item.participants === 0 && (
          <button
            type="button"
            className={`${smallBtn} text-rival-red`}
            disabled={busy}
            onClick={() => window.confirm(`Delete "${item.title}"? This can't be undone.`) && onAction(item, { delete: true })}
          >
            Delete
          </button>
        )}
      </div>
      {showCodes && <CodesPanel id={item.id} />}
      {showGuide && <GuideVideoField item={item} url={guideVideo} onSaved={onGuideSaved} />}
    </li>
  );
}

function Manage({ data, onEdit, onDuplicate, onChanged }) {
  const [category, setCategory] = useState("all");
  const [status, setStatus] = useState("all");
  const [source, setSource] = useState("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  // Pinned challenges (app/lib/challengeLayout.js): shown first in their section on the
  // Challenges page and Home. Saved as the id without its month, so a monthly test stays pinned.
  const [pins, setPins] = useState(() => data.templates?.pins || []);
  const [guides, setGuides] = useState(() => data.templates?.guideVideos || {});
  const titles = useMemo(() => {
    const out = {};
    for (const c of [...data.custom, ...data.auto]) if (!out[pinKey(c.id)]) out[pinKey(c.id)] = c.title.replace(/ · [A-Z][a-z]+$/, "");
    return out;
  }, [data]);

  async function savePins(next) {
    setBusy(true);
    setMessage(null);
    const r = await api({ action: "pins", ids: next });
    setBusy(false);
    if (!r.ok) return setMessage({ error: r.data.error || "Couldn't save the pins." });
    setPins(r.data.pins || next);
  }
  const togglePin = (item) => {
    const key = pinKey(item.id);
    if (pins.includes(key)) return savePins(pins.filter((p) => p !== key));
    if (pins.length >= MAX_PINS) return setMessage({ error: `Up to ${MAX_PINS} pins. Unpin one first.` });
    return savePins([...pins, key]);
  };
  const movePin = (key, delta) => {
    const i = pins.indexOf(key);
    const j = i + delta;
    if (i < 0 || j < 0 || j >= pins.length) return;
    const next = [...pins];
    [next[i], next[j]] = [next[j], next[i]];
    savePins(next);
  };

  const items = useMemo(() => {
    const all = [...data.custom.map((c) => ({ ...c, custom: true })), ...data.auto.map((c) => ({ ...c, custom: false }))];
    const fromMs = from ? centralInputToMs(`${from}T00:00`) : null;
    const toMs = to ? centralInputToMs(`${to}T23:59`) : null;
    return all
      .filter((c) => category === "all" || c.category === category)
      .filter((c) => status === "all" || c.status === status)
      .filter((c) => source === "all" || (source === "custom") === c.custom)
      .filter((c) => fromMs == null || (Number.isFinite(c.endsAt) && c.endsAt >= fromMs))
      .filter((c) => toMs == null || (Number.isFinite(c.startsAt) && c.startsAt <= toMs))
      .sort((a, b) => (b.startsAt ?? 0) - (a.startsAt ?? 0));
  }, [data, category, status, source, from, to]);

  async function onAction(item, change) {
    setBusy(true);
    setMessage(null);
    const r = change.delete ? await api({ action: "delete", id: item.id }) : await api({ action: "control", id: item.id, ...change });
    setBusy(false);
    if (!r.ok) return setMessage({ error: r.data.error || "Couldn't save." });
    onChanged();
  }

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <select className={inputCls} value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category">
          <option value="all">All categories</option>
          {CHALLENGE_CATEGORIES.map((c) => (
            <option key={c.name} value={c.name}>
              {c.name}
            </option>
          ))}
        </select>
        <select className={inputCls} value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
          <option value="all">Any status</option>
          {Object.entries(STATUS_LABELS).map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
        <select className={inputCls} value={source} onChange={(e) => setSource(e.target.value)} aria-label="Made by">
          <option value="all">Custom and automatic</option>
          <option value="custom">Custom</option>
          <option value="auto">Automatic</option>
        </select>
        <div />
        <label>
          <span className="text-[11px] text-muted-2">Running on or after</span>
          <input type="date" className={inputCls} value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label>
          <span className="text-[11px] text-muted-2">Running on or before</span>
          <input type="date" className={inputCls} value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
      </div>
      {message?.error && <p className="text-xs text-rival-red">{message.error}</p>}
      <section className="space-y-2 rounded-2xl border border-border-subtle bg-surface p-3" data-testid="pinned-list">
        <p className="text-sm font-bold text-foreground">Pinned to the top</p>
        <p className="text-[11px] text-muted-2">
          Pinned challenges show first in their category on the Challenges page (and first in Home&apos;s Upcoming Challenges), in this order.
          Monthly tests stay pinned every month. Use Pin to top on a challenge below.
        </p>
        {pins.length === 0 ? (
          <p className="text-[11px] text-muted-3">Nothing pinned. Sections order by start date, then members joined.</p>
        ) : (
          <ol className="space-y-1.5">
            {pins.map((key, i) => (
              <li key={key} className="flex items-center justify-between gap-2 text-xs">
                <span className="min-w-0 truncate text-foreground">
                  {i + 1}. {titles[key] || key}
                </span>
                <span className="flex shrink-0 gap-1">
                  <button type="button" className={smallBtn} disabled={busy || i === 0} onClick={() => movePin(key, -1)} aria-label={`Move ${titles[key] || key} up`}>
                    ↑
                  </button>
                  <button type="button" className={smallBtn} disabled={busy} onClick={() => savePins(pins.filter((p) => p !== key))}>
                    Unpin
                  </button>
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>
      <p className="text-[11px] text-muted-2">{items.length} challenge{items.length === 1 ? "" : "s"}</p>
      <ul className="space-y-2">
        {items.map((item) => (
          <Row
            key={`${item.custom ? "c" : "a"}:${item.id}`}
            item={item}
            onEdit={onEdit}
            onDuplicate={onDuplicate}
            onAction={onAction}
            busy={busy}
            pinned={pins.includes(pinKey(item.id))}
            onPin={togglePin}
            guideVideo={guides[guideKey(item.id)] || ""}
            onGuideSaved={(key, url) => setGuides((g) => ({ ...g, [key]: url }))}
          />
        ))}
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Templates (the automatic weekly / monthly challenges)
// ---------------------------------------------------------------------------------------------
const GOAL_UNITS = [
  ["mi", "Miles"],
  ["m", "Meters"],
  ["cal", "Calories"],
  ["reps", "Reps"],
];
const sportDraft = (s) => ({
  name: s.name,
  unit: s.unit,
  weekly: tiersToText(s.weekly),
  monthly: tiersToText(s.monthly),
  reviewOver: String(s.reviewOver ?? ""),
  maxPerLog: String(s.maxPerLog ?? ""),
});
const competitiveDraft = (t) => ({ title: t.title, summary: t.summary, description: t.description, goal: t.goal, seconds: String(t.seconds) });

function Templates({ templates, onSaved }) {
  const { goalSports, competitive } = templates;
  const [sports, setSports] = useState(() => Object.fromEntries(Object.entries(goalSports.current).map(([k, s]) => [k, sportDraft(s)])));
  const [comp, setComp] = useState(() => Object.fromEntries(competitive.current.map((t, i) => [competitive.defaults[i].key, competitiveDraft(t)])));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const setSport = (key, patch) => {
    setSports((s) => ({ ...s, [key]: { ...s[key], ...patch } }));
    setMessage(null);
  };
  const setComp1 = (key, patch) => {
    setComp((c) => ({ ...c, [key]: { ...c[key], ...patch } }));
    setMessage(null);
  };

  async function save() {
    setBusy(true);
    const body = {
      action: "templates",
      goalSports: Object.fromEntries(
        Object.entries(sports).map(([k, s]) => [
          k,
          { name: s.name, unit: s.unit, weekly: textToTiers(s.weekly), monthly: textToTiers(s.monthly), reviewOver: Number(s.reviewOver), maxPerLog: Number(s.maxPerLog) },
        ]),
      ),
      competitive: Object.fromEntries(Object.entries(comp).map(([k, t]) => [k, { ...t, seconds: Number(t.seconds) }])),
    };
    const result = await sendWithConfirm(body);
    setBusy(false);
    if (result.cancelled) return;
    if (!result.ok) return setMessage({ error: result.error });
    setMessage({ ok: "Saved. New weeks and months use it; members see it on their next load." });
    onSaved();
  }

  return (
    <div className="space-y-6">
      <p className="text-[11px] text-muted-2">
        The automatic challenges: a weekly and a monthly goal challenge per activity, and the monthly competitive Strength
        challenges. Defaults are in app/lib/runningGoals.js and app/lib/strengthChallenges.js; changes saved here win. Taking a
        tier out stops offering it, but members already in it keep it until it ends.
      </p>
      {Object.entries(sports).map(([key, s]) => {
        const current = goalSports.current[key] || {};
        const retired = [...(current.retiredWeekly || []).map((x) => `${x} weekly`), ...(current.retiredMonthly || []).map((x) => `${x} monthly`)];
        return (
          <section key={key} className="space-y-2 rounded-2xl border border-border-subtle bg-surface p-3">
            <div className="flex items-center justify-between">
              <p className="text-sm font-bold text-foreground">
                {goalSports.defaults[key].category} · {s.name}
              </p>
              <button type="button" className="text-[11px] font-semibold text-muted hover:text-foreground" onClick={() => setSport(key, sportDraft(goalSports.defaults[key]))}>
                Reset to default
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label>
                <span className="text-[11px] text-muted-2">Name</span>
                <input className={inputCls} value={s.name} maxLength={30} onChange={(e) => setSport(key, { name: e.target.value })} />
              </label>
              <label>
                <span className="text-[11px] text-muted-2">Unit</span>
                <select className={inputCls} value={s.unit} onChange={(e) => setSport(key, { unit: e.target.value })}>
                  {GOAL_UNITS.map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span className="text-[11px] text-muted-2">Weekly tiers</span>
                <input className={inputCls} value={s.weekly} onChange={(e) => setSport(key, { weekly: e.target.value })} />
              </label>
              <label>
                <span className="text-[11px] text-muted-2">Monthly tiers</span>
                <input className={inputCls} value={s.monthly} onChange={(e) => setSport(key, { monthly: e.target.value })} />
              </label>
              <label>
                <span className="text-[11px] text-muted-2">Review a log over</span>
                <input className={inputCls} inputMode="decimal" value={s.reviewOver} onChange={(e) => setSport(key, { reviewOver: e.target.value })} />
              </label>
              <label>
                <span className="text-[11px] text-muted-2">Max per log</span>
                <input className={inputCls} inputMode="decimal" value={s.maxPerLog} onChange={(e) => setSport(key, { maxPerLog: e.target.value })} />
              </label>
            </div>
            {retired.length > 0 && <p className="text-[11px] text-muted-2">Retired (kept for members already in): {retired.join(", ")}</p>}
          </section>
        );
      })}

      {Object.entries(comp).map(([key, t]) => (
        <section key={key} className="space-y-2 rounded-2xl border border-border-subtle bg-surface p-3">
          <div className="flex items-center justify-between">
            <p className="text-sm font-bold text-foreground">Strength · monthly · {t.title}</p>
            <button
              type="button"
              className="text-[11px] font-semibold text-muted hover:text-foreground"
              onClick={() => setComp1(key, competitiveDraft(competitive.defaults.find((d) => d.key === key)))}
            >
              Reset to default
            </button>
          </div>
          <label className="block">
            <span className="text-[11px] text-muted-2">Name</span>
            <input className={inputCls} value={t.title} maxLength={80} onChange={(e) => setComp1(key, { title: e.target.value })} />
          </label>
          <label className="block">
            <span className="text-[11px] text-muted-2">Summary</span>
            <input className={inputCls} value={t.summary} maxLength={200} onChange={(e) => setComp1(key, { summary: e.target.value })} />
          </label>
          <label className="block">
            <span className="text-[11px] text-muted-2">Description</span>
            <textarea className={`${inputCls} min-h-16`} value={t.description} maxLength={1000} onChange={(e) => setComp1(key, { description: e.target.value })} />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label>
              <span className="text-[11px] text-muted-2">Goal line</span>
              <input className={inputCls} value={t.goal} maxLength={80} onChange={(e) => setComp1(key, { goal: e.target.value })} />
            </label>
            <label>
              <span className="text-[11px] text-muted-2">Time limit (seconds)</span>
              <input className={inputCls} inputMode="numeric" value={t.seconds} onChange={(e) => setComp1(key, { seconds: e.target.value })} />
            </label>
          </div>
        </section>
      ))}

      {message?.error && <p className="text-xs text-rival-red">{message.error}</p>}
      {message?.ok && <p className="text-xs text-emerald-400">{message.ok}</p>}
      <button type="button" onClick={save} disabled={busy} className="btn btn-primary w-full">
        {busy ? "Saving…" : "Save templates"}
      </button>
    </div>
  );
}

// HYROX Wall Balls (division ball weights and targets) and DEKA (movement standards, Dead Ball, Box and RAM
// equipment): saved straight away with the "test-settings" action, merged into what's saved, so the
// challenge pages' movement standard editors and this form never overwrite each other.
const DEKA_EQUIPMENT_MOVEMENTS = Object.entries(DEKA_MOVEMENTS).filter(([, m]) => m.equipment);
const WALL_BALL_DIVS = [
  ["open", "Open"],
  ["pro", "Pro"],
];
const DIV_FIELDS = [
  ["weightMen", "Ball (men)", "e.g. 6 kg"],
  ["weightWomen", "Ball (women)", "e.g. 4 kg"],
  ["targetMen", "Target (men)", "e.g. 3.0 m"],
  ["targetWomen", "Target (women)", "e.g. 2.7 m"],
];

function TestSettings({ tests, onSaved }) {
  const [wall, setWall] = useState(() => tests?.hyrox_wall_balls || { movementStandard: "", divisions: {} });
  // DEKA movements with equipment (Dead Ball, Box, RAM): app/lib/dekaTests.js.
  const [deka, setDeka] = useState(() => tests?.deka_tests?.movements || {});
  // Max Air Squats / Max Burpees (app/lib/strengthChallenges.js): one movement standard each.
  const [maxRep, setMaxRep] = useState(() => tests?.strength_max_tests?.movements || {});
  const [busy, setBusy] = useState(null);
  const [message, setMessage] = useState(null);

  async function save(which) {
    setBusy(which);
    setMessage(null);
    const body =
      which === "wall"
        ? { action: "test-settings", key: "hyrox_wall_balls", patch: wall }
        : MAX_REP_MOVEMENTS[which]
          ? { action: "test-settings", key: "strength_max_tests", group: which, patch: { movementStandard: maxRep[which]?.movementStandard || "" } }
          : { action: "test-settings", key: "deka_tests", group: which, patch: deka[which] || {} };
    const result = await api(body);
    setBusy(null);
    if (!result.ok) return setMessage({ which, error: result.data.error || "Couldn't save." });
    setMessage({ which, ok: "Saved. Members see it on their next load." });
    onSaved();
  }
  const note = (which) =>
    message?.which === which ? (
      <p className={`text-xs ${message.error ? "text-rival-red" : "text-emerald-400"}`}>{message.error || message.ok}</p>
    ) : null;

  return (
    <div className="space-y-4" data-testid="test-settings">
      {Object.entries(MAX_REP_MOVEMENTS).map(([movement, m]) => (
        <section key={movement} className="space-y-2 rounded-2xl border border-border-subtle bg-surface p-3" data-testid={`max-rep-settings-${movement}`}>
          <p className="text-sm font-bold text-foreground">Strength · Max {m.name} (30 seconds, 1 minute)</p>
          <label className="block">
            <span className="text-[11px] text-muted-2">Movement standard, shown before members record</span>
            <textarea
              className={`${inputCls} min-h-20`}
              maxLength={2000}
              aria-label={`Max ${m.name} movement standard`}
              placeholder={movement === "burpees" ? "e.g. Chest touches the floor, then jump at the top with hands overhead." : "e.g. Hip crease below the knee, then stand up to full hip extension."}
              value={maxRep[movement]?.movementStandard || ""}
              onChange={(e) => setMaxRep((d) => ({ ...d, [movement]: { movementStandard: e.target.value } }))}
            />
          </label>
          {note(movement)}
          <button type="button" onClick={() => save(movement)} disabled={busy === movement} className="btn btn-primary w-full">
            {busy === movement ? "Saving…" : `Save Max ${m.name}`}
          </button>
        </section>
      ))}
      <section className="space-y-2 rounded-2xl border border-border-subtle bg-surface p-3">
        <p className="text-sm font-bold text-foreground">HYROX · Wall Balls (30 seconds, 1 minute)</p>
        <p className="text-[11px] text-muted-2">Each division&apos;s ball and target, shown before members record. Tests are listed in app/lib/hyroxWallBalls.js.</p>
        {WALL_BALL_DIVS.map(([key, label]) => (
          <div key={key} className="grid grid-cols-2 gap-2">
            <p className="col-span-2 text-xs font-bold text-foreground">{label}</p>
            {DIV_FIELDS.map(([field, fieldLabel, placeholder]) => (
              <label key={field}>
                <span className="text-[11px] text-muted-2">{fieldLabel}</span>
                <input
                  className={inputCls}
                  maxLength={40}
                  placeholder={placeholder}
                  aria-label={`${label} ${fieldLabel}`}
                  value={wall.divisions?.[key]?.[field] || ""}
                  onChange={(e) =>
                    setWall((w) => ({ ...w, divisions: { ...w.divisions, [key]: { ...(w.divisions?.[key] || {}), [field]: e.target.value } } }))
                  }
                />
              </label>
            ))}
          </div>
        ))}
        <label className="block">
          <span className="text-[11px] text-muted-2">Movement standard (optional)</span>
          <textarea
            className={`${inputCls} min-h-20`}
            maxLength={2000}
            aria-label="Wall Balls movement standard"
            value={wall.movementStandard || ""}
            onChange={(e) => setWall((w) => ({ ...w, movementStandard: e.target.value }))}
          />
        </label>
        {note("wall")}
        <button type="button" onClick={() => save("wall")} disabled={busy === "wall"} className="btn btn-primary w-full">
          {busy === "wall" ? "Saving…" : "Save Wall Balls"}
        </button>
      </section>

      {DEKA_EQUIPMENT_MOVEMENTS.map(([movement, m]) => {
        const values = deka[movement] || {};
        const set = (field, value) => setDeka((d) => ({ ...d, [movement]: { ...(d[movement] || {}), [field]: value } }));
        const [menField, womenField] = equipmentFields(movement);
        return (
          <section key={movement} className="space-y-2 rounded-2xl border border-border-subtle bg-surface p-3" data-testid={`deka-settings-${movement}`}>
            <p className="text-sm font-bold text-foreground">DEKA · {m.name} (30 seconds, 1 minute)</p>
            <div className="grid grid-cols-2 gap-2">
              {[
                [menField, "men", m.equipment.example[0]],
                [womenField, "women", m.equipment.example[1]],
              ].map(([field, who, example]) => (
                <label key={field}>
                  <span className="text-[11px] text-muted-2">
                    {m.equipment.label} ({who})
                  </span>
                  <input
                    className={inputCls}
                    maxLength={40}
                    placeholder={`e.g. ${example}`}
                    aria-label={`${m.name} ${m.equipment.label.toLowerCase()} ${who}`}
                    value={values[field] || ""}
                    onChange={(e) => set(field, e.target.value)}
                  />
                </label>
              ))}
            </div>
            <label className="block">
              <span className="text-[11px] text-muted-2">Movement standard</span>
              <textarea
                className={`${inputCls} min-h-20`}
                maxLength={2000}
                aria-label={`${m.name} movement standard`}
                value={values.movementStandard || ""}
                onChange={(e) => set("movementStandard", e.target.value)}
              />
            </label>
            {note(movement)}
            <button type="button" onClick={() => save(movement)} disabled={busy === movement} className="btn btn-primary w-full">
              {busy === movement ? "Saving…" : `Save ${m.name}`}
            </button>
          </section>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Formats (app/lib/challengeFormats.js): one challenge per movement with selectable formats. Each
// format can be switched off here (it isn't listed or joinable; members already in it keep it).
// Competitive or Personal is set by the rule in app/lib/challengeRules.js, shown next to each.
// Saved in challenge_templates "challenge_tests" (20270109000000_challenge_tests.sql).
// ---------------------------------------------------------------------------------------------
function FormatSwitches({ formats, onSaved }) {
  const [busy, setBusy] = useState(null);
  const [message, setMessage] = useState(null);
  const [open, setOpen] = useState(false);
  async function toggle(group, format) {
    const id = `${group.base}:${format.key}`;
    setBusy(id);
    setMessage(null);
    const result = await api({ action: "test-settings", key: "challenge_tests", group: "formats", patch: { base: group.base, format: format.key, on: !format.on } });
    setBusy(null);
    if (!result.ok) return setMessage(result.data.error || "Couldn't save.");
    onSaved();
  }
  const byCategory = (formats || []).reduce((acc, g) => ((acc[g.category] = acc[g.category] || []).push(g), acc), {});
  return (
    <section className="space-y-3 rounded-2xl border border-border-subtle bg-surface p-3" data-testid="format-switches">
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex w-full items-center justify-between text-left">
        <span>
          <span className="block text-sm font-bold text-foreground">Formats</span>
          <span className="block text-[11px] text-muted-2">
            One challenge per movement; each format has its own leaderboard and points. Switch a format off to stop listing it.
          </span>
        </span>
        <span className="text-xs font-semibold text-rival-red">{open ? "Hide" : "Show"}</span>
      </button>
      {open && (
        <>
          <p className="rounded-xl bg-background p-2 text-[11px] text-muted-2">
            Competitive only if it fits a video of 60 seconds or less, or is a machine with a monitor (15–30 s finish clip), or a GPS app / treadmill time trial.
            Anything longer (holds, carries, sleds, unbroken sets) is Personal: no points, no leaderboard, a badge.
          </p>
          {message && <p className="text-xs text-rival-red">{message}</p>}
          {Object.entries(byCategory).map(([category, groups]) => (
            <div key={category} className="space-y-2">
              <p className="text-label uppercase text-muted-2">{category}</p>
              {groups.map((g) => (
                <div key={g.base} className="rounded-xl border border-border-subtle bg-background p-2.5" data-testid={`formats-${g.base}`}>
                  <p className="text-xs font-bold text-foreground">{g.name}</p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {g.formats.map((f) => (
                      <button
                        key={f.key}
                        type="button"
                        disabled={busy !== null}
                        onClick={() => toggle(g, f)}
                        aria-pressed={f.on}
                        className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                          f.on ? "border-rival-red/60 bg-rival-red/10 text-foreground" : "border-border-subtle text-muted-3 line-through"
                        }`}
                      >
                        {f.label} · {f.mode === "personal" ? "Personal" : "Competitive"}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ))}
        </>
      )}
    </section>
  );
}

// The new tests' movement standards and equipment (app/lib/testCatalog.js), and the Olympic
// Weightlifting complexes (name + movements). The same text can be edited on each challenge page.
function CatalogSettings({ catalog, settings, onSaved }) {
  const [values, setValues] = useState(() => settings?.movements || {});
  const [complexes, setComplexes] = useState(() =>
    (settings?.complexes || []).map((c) => ({ ...c, movementsText: c.movements.join(" + ") }))
  );
  const [busy, setBusy] = useState(null);
  const [message, setMessage] = useState(null);
  const [open, setOpen] = useState(null);

  async function save(which, body) {
    setBusy(which);
    setMessage(null);
    const result = await api({ action: "test-settings", key: "challenge_tests", ...body });
    setBusy(null);
    if (!result.ok) return setMessage({ which, error: result.data.error || "Couldn't save." });
    setMessage({ which, ok: "Saved. Members see it on their next load." });
    onSaved();
  }
  const note = (which) =>
    message?.which === which ? <p className={`text-xs ${message.error ? "text-rival-red" : "text-emerald-400"}`}>{message.error || message.ok}</p> : null;
  const set = (key, field, value) => setValues((v) => ({ ...v, [key]: { ...(v[key] || {}), [field]: value } }));
  const categories = [...new Set((catalog || []).map((m) => m.category))];

  return (
    <div className="space-y-3" data-testid="catalog-settings">
      {categories.map((category) => (
        <section key={category} className="space-y-2 rounded-2xl border border-border-subtle bg-surface p-3">
          <button type="button" onClick={() => setOpen((o) => (o === category ? null : category))} className="flex w-full items-center justify-between text-left">
            <span className="text-sm font-bold text-foreground">{category} · new tests</span>
            <span className="text-xs font-semibold text-rival-red">{open === category ? "Hide" : "Edit"}</span>
          </button>
          {open === category &&
            catalog
              .filter((m) => m.category === category)
              .map((m) => (
                <div key={m.key} className="space-y-2 rounded-xl border border-border-subtle bg-background p-2.5" data-testid={`catalog-${m.key}`}>
                  <p className="text-xs font-bold text-foreground">
                    {m.name} <span className="font-normal text-muted-2">({m.formats.map((f) => f.label).join(", ")})</span>
                  </p>
                  {m.equipment && (
                    <div className="grid grid-cols-2 gap-2">
                      {[
                        ["equipmentMen", "men"],
                        ["equipmentWomen", "women"],
                      ].map(([field, who]) => (
                        <label key={field}>
                          <span className="text-[11px] text-muted-2">
                            {m.equipment} ({who})
                          </span>
                          <input
                            className={inputCls}
                            maxLength={40}
                            aria-label={`${m.name} ${m.equipment.toLowerCase()} ${who}`}
                            value={values[m.key]?.[field] || ""}
                            onChange={(e) => set(m.key, field, e.target.value)}
                          />
                        </label>
                      ))}
                    </div>
                  )}
                  <label className="block">
                    <span className="text-[11px] text-muted-2">Movement standard</span>
                    <textarea
                      className={`${inputCls} min-h-16`}
                      maxLength={2000}
                      aria-label={`${m.name} movement standard`}
                      value={values[m.key]?.movementStandard || ""}
                      onChange={(e) => set(m.key, "movementStandard", e.target.value)}
                    />
                  </label>
                  {note(m.key)}
                  <button
                    type="button"
                    onClick={() => save(m.key, { group: m.key, patch: values[m.key] || {} })}
                    disabled={busy === m.key}
                    className="btn btn-secondary w-full"
                  >
                    {busy === m.key ? "Saving…" : `Save ${m.name}`}
                  </button>
                </div>
              ))}
        </section>
      ))}

      <section className="space-y-2 rounded-2xl border border-border-subtle bg-surface p-3" data-testid="owl-complexes">
        <p className="text-sm font-bold text-foreground">Olympic Weightlifting · Complexes</p>
        <p className="text-[11px] text-muted-2">
          A name and its movements, joined with + (e.g. Clean + Front Squat + Jerk). Each gets a personal lift log (1RM and/or 3RM) with PR tracking. Write its movement standard
          above once saved.
        </p>
        {complexes.map((c, i) => (
          <div key={i} className="space-y-2 rounded-xl border border-border-subtle bg-background p-2.5">
            <input
              className={inputCls}
              maxLength={60}
              placeholder="Name, e.g. Clean Complex"
              aria-label={`Complex ${i + 1} name`}
              value={c.name}
              onChange={(e) => setComplexes((list) => list.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
            />
            <input
              className={inputCls}
              placeholder="Clean + Front Squat + Jerk"
              aria-label={`Complex ${i + 1} movements`}
              value={c.movementsText}
              onChange={(e) => setComplexes((list) => list.map((x, j) => (j === i ? { ...x, movementsText: e.target.value } : x)))}
            />
            <div className="flex items-center gap-3 text-[11px] text-muted">
              {[1, 3].map((r) => (
                <label key={r} className="flex items-center gap-1">
                  <input
                    type="checkbox"
                    className="accent-rival-red"
                    checked={(c.rms || [1]).includes(r)}
                    onChange={(e) =>
                      setComplexes((list) =>
                        list.map((x, j) =>
                          j === i ? { ...x, rms: e.target.checked ? [...new Set([...(x.rms || [1]), r])] : (x.rms || [1]).filter((y) => y !== r) } : x
                        )
                      )
                    }
                  />
                  {r}RM
                </label>
              ))}
              <button type="button" onClick={() => setComplexes((list) => list.filter((_, j) => j !== i))} className="ml-auto font-semibold text-rival-red">
                Remove
              </button>
            </div>
          </div>
        ))}
        <button
          type="button"
          onClick={() => setComplexes((list) => [...list, { name: "", movementsText: "", rms: [1] }])}
          className="text-xs font-semibold text-rival-red"
          disabled={complexes.length >= 20}
        >
          + Add a complex
        </button>
        {note("complexes")}
        <button
          type="button"
          disabled={busy === "complexes"}
          onClick={() =>
            save("complexes", {
              group: "complexes",
              patch: { complexes: complexes.map((c) => ({ key: c.key, name: c.name, movements: c.movementsText, rms: c.rms })) },
            })
          }
          className="btn btn-primary w-full"
        >
          {busy === "complexes" ? "Saving…" : "Save complexes"}
        </button>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Home by sport (app/lib/homeSports.js): which challenge categories Home shows for each sport.
function HomeSports({ homeSports, onSaved }) {
  const [map, setMap] = useState(() => homeSports?.current || homeSports?.defaults || {});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  if (!homeSports) return null;
  const toggle = (sport, category) =>
    setMap((m) => {
      const list = m[sport] || [];
      return { ...m, [sport]: list.includes(category) ? list.filter((c) => c !== category) : [...list, category] };
    });
  const save = async (reset) => {
    setBusy(true);
    setMessage(null);
    const r = await api(reset ? { action: "home-sports", reset: true } : { action: "home-sports", map });
    setBusy(false);
    if (!r.ok) return setMessage({ error: r.data.error || "Couldn't save." });
    setMap(r.data.map);
    setMessage({ ok: "Saved. Home uses it the next time members open the app." });
    onSaved?.();
  };
  return (
    <section className="space-y-3 rounded-2xl border border-border-subtle bg-surface p-3" data-testid="home-sports-editor">
      <div>
        <p className="text-sm font-bold text-foreground">Home by sport</p>
        <p className="text-[11px] text-muted-2">
          Members pick a main sport (and any extras). Home only shows challenges from the categories checked for their sports. The
          Challenges page still shows everything.
        </p>
      </div>
      {HOME_SPORTS.map((sport) => (
        <fieldset key={sport} className="rounded-xl border border-border-subtle p-2">
          <legend className={`${labelCls} px-1`}>{sport}</legend>
          <div className="flex flex-wrap gap-1.5">
            {HOME_SPORT_CATEGORIES.map((category) => {
              const on = (map[sport] || []).includes(category);
              return (
                <button
                  key={category}
                  type="button"
                  aria-pressed={on}
                  aria-label={`${sport}: ${category}`}
                  onClick={() => toggle(sport, category)}
                  className={`${smallBtn} ${on ? "border-rival-red bg-rival-red/10 text-rival-red" : ""}`}
                >
                  {category}
                </button>
              );
            })}
          </div>
        </fieldset>
      ))}
      {message?.error && <p className="text-xs text-rival-red">{message.error}</p>}
      {message?.ok && <p className="text-xs text-emerald-400">{message.ok}</p>}
      <div className="flex gap-2">
        <button type="button" className="btn btn-primary flex-1 px-4 py-2 text-xs" disabled={busy} onClick={() => save(false)}>
          Save
        </button>
        <button type="button" className={smallBtn} disabled={busy} onClick={() => save(true)}>
          Reset to default
        </button>
      </div>
    </section>
  );
}

export default function AdminChallenges() {
  const [tab, setTab] = useState("manage");
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [reload, setReload] = useState(0);
  const [editing, setEditing] = useState(null); // { id, def, original, participants, seq }
  const [seq, setSeq] = useState(0);
  const open = (next) => {
    setSeq((n) => n + 1);
    setEditing({ ...next, seq: seq + 1 });
    setTab("build");
    setNotice(null);
  };
  const [notice, setNotice] = useState(null);

  useEffect(() => {
    let cancelled = false;
    api().then((r) => {
      if (cancelled) return;
      if (r.ok) {
        setData(r.data);
        setLoadError(null);
      } else setLoadError(r.data.error || "Couldn't load challenges.");
    });
    return () => {
      cancelled = true;
    };
  }, [reload]);

  const refresh = () => setReload((n) => n + 1);
  const startNew = () => open({ id: null, def: blankDef(), original: null, participants: 0 });
  const startEdit = (item) => open({ id: item.id, def: { ...blankDef(), ...item.def }, original: item.def, participants: item.participants });
  const startDuplicate = (item) =>
    open({
      id: null,
      def: { ...blankDef(), ...item.def, title: `Copy of ${item.def.title}`.slice(0, 80), visibility: "draft", publishAt: "" },
      original: null,
      participants: 0,
    });

  if (loadError && !data) return <p className="text-sm text-rival-red">{loadError}</p>;
  if (!data) return <p className="text-sm text-muted-2">Loading challenges…</p>;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-extrabold text-foreground">Challenges</h1>
        <button type="button" onClick={startNew} disabled={!data.ready} className="btn btn-primary px-4 py-2 text-xs">
          New challenge
        </button>
      </div>
      {!data.ready && (
        <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] font-semibold text-amber-400">
          Run supabase/migrations/20270101000000_challenge_builder.sql in Supabase to create, pause or edit challenges here. Until
          then the list shows the automatic challenges only.
        </p>
      )}
      {notice && <p className="rounded-xl bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-400">{notice}</p>}
      <nav className="flex gap-2">
        {[
          ["manage", "Manage"],
          ["build", editing?.id ? "Edit" : "Build"],
          ["templates", "Templates"],
        ].map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => (id === "build" && !editing ? startNew() : setTab(id))}
            disabled={!data.ready && id !== "manage"}
            className={`${smallBtn} ${tab === id ? "border-rival-red text-rival-red" : ""}`}
          >
            {label}
          </button>
        ))}
      </nav>

      {tab === "manage" && <Manage data={data} onEdit={startEdit} onDuplicate={startDuplicate} onChanged={refresh} />}
      {tab === "build" && editing && (
        <Builder
          key={editing.seq}
          editing={editing}
          now={data.now}
          onSaved={(_id, visibility) => {
            setEditing(null);
            setTab("manage");
            setNotice(visibility === "draft" ? "Draft saved. Only admins can see it." : visibility === "scheduled" ? "Saved. It goes live at the time you set." : "Saved. Members can see it now.");
            refresh();
          }}
          onCancel={() => {
            setEditing(null);
            setTab("manage");
          }}
        />
      )}
      {tab === "templates" && (
        <>
          <HomeSports key={`home-sports-${data.now}`} homeSports={data.templates.homeSports} />
          <FormatSwitches formats={data.templates.formats} onSaved={refresh} />
          <TestSettings key="test-settings" tests={data.templates.tests} onSaved={refresh} />
          <CatalogSettings key={`catalog-${data.now}`} catalog={data.templates.catalog} settings={data.templates.tests?.challenge_tests} onSaved={refresh} />
          <Templates key={data.now} templates={data.templates} onSaved={refresh} />
        </>
      )}
    </div>
  );
}
