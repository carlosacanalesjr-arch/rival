"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import CodeInput from "@/app/components/access/CodeInput";
import {
  adminCreateCodes,
  adminFetchCodes,
  adminFetchOwners,
  adminFetchRedemptions,
  adminFetchSettings,
  adminSetCodeActive,
  adminUpdateSettings,
  APPLIES_TO,
  CODE_KINDS,
  CODE_PROGRAMS,
  codesToCsv,
  describeBenefit,
  downloadCsv,
  kindLabel,
} from "@/app/lib/accessCodes";

// Admin > Codes: invite-only settings, creating codes (one, custom or generated, or a batch with
// CSV export), and every code with its redemptions and an on/off switch.

const DURATIONS = [
  { value: "1", label: "First month" },
  { value: "3", label: "3 months" },
  { value: "6", label: "6 months" },
  { value: "12", label: "12 months" },
  { value: "", label: "Every month" },
];

const inputClass =
  "min-h-11 w-full rounded-xl border border-border-subtle bg-background px-3 text-sm text-foreground focus:border-rival-red focus:outline-none";
const labelClass = "mb-1 block text-[11px] font-semibold uppercase tracking-wide text-muted-2";

const nowMs = () => Date.now();
const formatDay = (iso) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const formatWhen = (iso) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
// A date picked as "valid until Jan 7" lasts through the end of Jan 7 (local time).
const dayStart = (ymd) => (ymd ? new Date(`${ymd}T00:00:00`).toISOString() : "");
const dayAfter = (ymd) => {
  if (!ymd) return "";
  const d = new Date(`${ymd}T00:00:00`);
  d.setDate(d.getDate() + 1);
  return d.toISOString();
};
const lastDay = (iso) => formatDay(new Date(Date.parse(iso) - 1).toISOString());

// "Active", "Scheduled", "Expired", "Used up", "Off".
function codeState(c, now) {
  if (!c.active) return { label: "Off", tone: "text-muted bg-surface-raised" };
  if (c.valid_until && Date.parse(c.valid_until) <= now) return { label: "Expired", tone: "text-muted bg-surface-raised" };
  if (c.max_uses != null && c.uses >= c.max_uses) return { label: "Used up", tone: "text-muted bg-surface-raised" };
  if (c.valid_from && Date.parse(c.valid_from) > now) return { label: "Scheduled", tone: "text-amber-500 bg-amber-500/15" };
  return { label: "Active", tone: "text-emerald-400 bg-emerald-500/15" };
}

function validityLine(c) {
  if (!c.valid_from && !c.valid_until) return "No date limits";
  if (c.valid_from && c.valid_until) return `${formatDay(c.valid_from)} – ${lastDay(c.valid_until)}`;
  return c.valid_from ? `From ${formatDay(c.valid_from)}` : `Until ${lastDay(c.valid_until)}`;
}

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

function Choice({ selected, onClick, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={`min-h-11 flex-1 rounded-xl border px-2 text-xs font-bold ${
        selected ? "border-rival-red bg-rival-red/15 text-rival-red" : "border-border-subtle bg-background text-muted"
      }`}
    >
      {children}
    </button>
  );
}

function Check({ checked, onChange, label, hint }) {
  return (
    <label className="flex min-h-11 items-start gap-3 py-1">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-1 h-4 w-4 accent-rival-red" />
      <span className="text-sm text-foreground">
        {label}
        {hint && <span className="block text-[11px] text-muted-2">{hint}</span>}
      </span>
    </label>
  );
}

// ---- Settings ---------------------------------------------------------------------------------

function SettingsCard({ settings, onSaved }) {
  const [draft, setDraft] = useState(settings);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const set = (patch) => setDraft((d) => ({ ...d, ...patch }));
  const num = (key) => (e) => set({ [key]: e.target.value === "" ? "" : Number(e.target.value) });

  const save = async () => {
    setBusy(true);
    setMessage(null);
    const r = await adminUpdateSettings({
      invite_only: draft.invite_only,
      member_invites: Number(draft.member_invites),
      member_invite_days: Number(draft.member_invite_days),
      default_app_access_days: Number(draft.default_app_access_days),
      new_member_days: Number(draft.new_member_days),
    });
    setBusy(false);
    if (r.status !== "ok") return setMessage({ ok: false, text: r.error || "Couldn't save." });
    setMessage({ ok: true, text: "Saved." });
    onSaved(r.settings);
  };

  return (
    <Card title="Settings">
      <Check
        checked={draft.invite_only}
        onChange={(v) => set({ invite_only: v })}
        label="Invite-only signup"
        hint="New members need a valid app access code to create an account. Off: anyone can sign up."
      />
      <div className="mt-2 grid grid-cols-2 gap-2">
        <div>
          <label className={labelClass}>Invites per member</label>
          <input type="number" min="0" max="50" value={draft.member_invites} onChange={num("member_invites")} className={inputClass} />
        </div>
        <div>
          <label className={labelClass}>Free days per invite</label>
          <input type="number" min="1" value={draft.member_invite_days} onChange={num("member_invite_days")} className={inputClass} />
        </div>
        <div>
          <label className={labelClass}>Default free days (new codes)</label>
          <input type="number" min="1" value={draft.default_app_access_days} onChange={num("default_app_access_days")} className={inputClass} />
        </div>
        <div>
          <label className={labelClass}>&quot;New member&quot; = joined within (days)</label>
          <input type="number" min="0" value={draft.new_member_days} onChange={num("new_member_days")} className={inputClass} />
        </div>
      </div>
      <p className="mt-2 text-[11px] text-muted-2">
        Members get their invite codes the first time they open Profile. Raising the number gives everyone more; lowering it
        doesn&apos;t take back codes already given.
      </p>
      <div className="mt-3 flex items-center gap-3">
        <button type="button" onClick={save} disabled={busy} className="min-h-11 rounded-full bg-rival-red px-5 text-sm font-bold text-white disabled:opacity-50">
          {busy ? "Saving…" : "Save settings"}
        </button>
        {message && <span className={`text-xs ${message.ok ? "text-emerald-400" : "text-rival-red"}`}>{message.text}</span>}
      </div>
    </Card>
  );
}

// ---- Create -----------------------------------------------------------------------------------

function blankForm(settings) {
  return {
    kind: "app_access",
    mode: "custom", // custom | generate
    code: "",
    count: 1,
    days: settings?.default_app_access_days || 30,
    program_id: CODE_PROGRAMS.includes("Pilates") ? "Pilates" : CODE_PROGRAMS[0],
    applies_to: "membership",
    discount_percent: 20,
    discount_months: "1",
    from: "",
    until: "",
    max_uses: "",
    one_per_person: true,
    new_members_only: false,
    note: "",
  };
}

function CreateCard({ settings, onCreated }) {
  const [form, setForm] = useState(() => blankForm(settings));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  // { codes, fields } after creating
  const [created, setCreated] = useState(null);
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const batch = form.mode === "generate" && Number(form.count) > 1;

  const problems = [];
  if (form.mode === "custom" && !/^[A-Z0-9]{3,32}$/.test(form.code)) problems.push("a code of 3–32 letters or digits");
  if (form.mode === "generate" && !(Number(form.count) >= 1 && Number(form.count) <= 1000)) problems.push("a quantity from 1 to 1000");
  if (form.kind !== "discount" && !(Number(form.days) >= 1)) problems.push("the number of days");
  if (form.kind === "discount" && !(Number(form.discount_percent) >= 1 && Number(form.discount_percent) <= 100)) problems.push("a discount from 1 to 100%");
  if (form.from && form.until && form.until < form.from) problems.push("an end date on or after the start date");
  if (form.max_uses !== "" && !(Number(form.max_uses) >= 1)) problems.push("max uses of at least 1 (or blank for no limit)");

  const submit = async (e) => {
    e.preventDefault();
    if (problems.length || busy) return;
    setBusy(true);
    setError(null);
    const fields = {
      kind: form.kind,
      applies_to: form.kind === "discount" ? form.applies_to : undefined,
      program_id: form.kind === "program_access" || (form.kind === "discount" && form.applies_to === "program") ? form.program_id : undefined,
      days: form.kind === "discount" ? undefined : Number(form.days),
      discount_percent: form.kind === "discount" ? Number(form.discount_percent) : undefined,
      discount_months: form.kind === "discount" ? form.discount_months : undefined,
      valid_from: dayStart(form.from),
      valid_until: dayAfter(form.until),
      // A batch of generated codes is one-time codes unless a limit is set.
      max_uses: form.max_uses === "" ? (batch ? "1" : "") : String(form.max_uses),
      one_per_person: form.one_per_person,
      new_members_only: form.new_members_only,
      note: form.note,
    };
    const r = await adminCreateCodes(fields, form.mode === "custom" ? form.code : null, form.mode === "generate" ? Number(form.count) : 1);
    setBusy(false);
    if (r.status !== "ok") return setError(r.error || "Couldn't create the codes.");
    setCreated({ codes: r.codes, fields });
    onCreated();
  };

  const exportCreated = () => {
    const f = created.fields;
    const rows = created.codes.map((code) => ({
      code,
      kind: f.kind,
      applies_to: f.applies_to,
      program_id: f.program_id,
      days: f.days,
      discount_percent: f.discount_percent,
      discount_months: f.discount_months ? Number(f.discount_months) : null,
      valid_from: f.valid_from || null,
      valid_until: f.valid_until || null,
      max_uses: f.max_uses ? Number(f.max_uses) : null,
      uses: 0,
      one_per_person: f.one_per_person,
      new_members_only: f.new_members_only,
      active: true,
      note: f.note,
    }));
    downloadCsv(`kairos-codes-${new Date().toISOString().slice(0, 10)}.csv`, codesToCsv(rows));
  };

  return (
    <Card title="Create codes">
      <form onSubmit={submit} className="space-y-4">
        <div>
          <span className={labelClass}>Type</span>
          <div className="flex gap-2">
            {CODE_KINDS.map((k) => (
              <Choice key={k.id} selected={form.kind === k.id} onClick={() => set({ kind: k.id })}>
                {k.label}
              </Choice>
            ))}
          </div>
          <p className="mt-1 text-[11px] text-muted-2">{CODE_KINDS.find((k) => k.id === form.kind)?.hint}</p>
        </div>

        <div>
          <span className={labelClass}>Code</span>
          <div className="flex gap-2">
            <Choice selected={form.mode === "custom"} onClick={() => set({ mode: "custom" })}>
              Custom
            </Choice>
            <Choice selected={form.mode === "generate"} onClick={() => set({ mode: "generate" })}>
              Auto-generate
            </Choice>
          </div>
          {form.mode === "custom" ? (
            <CodeInput value={form.code} onChange={(v) => set({ code: v })} className="mt-2" />
          ) : (
            <div className="mt-2 flex items-center gap-2">
              <input
                type="number"
                min="1"
                max="1000"
                value={form.count}
                onChange={(e) => set({ count: e.target.value })}
                aria-label="How many codes"
                className={`${inputClass} w-28`}
              />
              <span className="text-xs text-muted">
                {batch ? "codes (a batch; each one-time unless you set max uses)" : "code"}
              </span>
            </div>
          )}
        </div>

        {form.kind === "app_access" && (
          <div>
            <label className={labelClass}>Free membership (days)</label>
            <input type="number" min="1" value={form.days} onChange={(e) => set({ days: e.target.value })} className={inputClass} />
          </div>
        )}

        {form.kind === "program_access" && (
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className={labelClass}>Program</label>
              <select value={form.program_id} onChange={(e) => set({ program_id: e.target.value })} className={inputClass}>
                {CODE_PROGRAMS.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass}>Unlocked for (days)</label>
              <input type="number" min="1" value={form.days} onChange={(e) => set({ days: e.target.value })} className={inputClass} />
            </div>
          </div>
        )}

        {form.kind === "discount" && (
          <div className="space-y-2">
            <div>
              <span className={labelClass}>Applies to</span>
              <div className="flex gap-2">
                {APPLIES_TO.map((a) => (
                  <Choice key={a.id} selected={form.applies_to === a.id} onClick={() => set({ applies_to: a.id })}>
                    {a.label}
                  </Choice>
                ))}
              </div>
            </div>
            {form.applies_to === "program" && (
              <select value={form.program_id} onChange={(e) => set({ program_id: e.target.value })} aria-label="Program" className={inputClass}>
                {CODE_PROGRAMS.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            )}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={labelClass}>% off</label>
                <input
                  type="number"
                  min="1"
                  max="100"
                  value={form.discount_percent}
                  onChange={(e) => set({ discount_percent: e.target.value })}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>For</label>
                <select value={form.discount_months} onChange={(e) => set({ discount_months: e.target.value })} className={inputClass}>
                  {DURATIONS.map((d) => (
                    <option key={d.label} value={d.value}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className={labelClass}>Valid from</label>
            <input type="date" value={form.from} onChange={(e) => set({ from: e.target.value })} className={inputClass} />
          </div>
          <div>
            <label className={labelClass}>Valid until (last day)</label>
            <input type="date" value={form.until} onChange={(e) => set({ until: e.target.value })} className={inputClass} />
          </div>
        </div>

        <div>
          <label className={labelClass}>Max total uses</label>
          <input
            type="number"
            min="1"
            value={form.max_uses}
            onChange={(e) => set({ max_uses: e.target.value })}
            placeholder={batch ? "1 per code" : "No limit"}
            className={inputClass}
          />
        </div>
        <div>
          <Check checked={form.one_per_person} onChange={(v) => set({ one_per_person: v })} label="One use per person" />
          <Check
            checked={form.new_members_only}
            onChange={(v) => set({ new_members_only: v })}
            label="New members only"
            hint={`Signing up, or joined in the last ${settings?.new_member_days ?? 7} days.`}
          />
        </div>
        <div>
          <label className={labelClass}>Note (only you see it)</label>
          <input value={form.note} onChange={(e) => set({ note: e.target.value.slice(0, 200) })} placeholder="e.g. Gym partner launch" className={inputClass} />
        </div>

        {problems.length > 0 && <p className="text-xs text-muted-2">Still needed: {problems.join(", ")}.</p>}
        {error && <p className="text-xs text-rival-red">{error}</p>}
        <button
          type="submit"
          disabled={problems.length > 0 || busy}
          className="min-h-11 w-full rounded-full bg-rival-red text-sm font-bold text-white hover:bg-red-600 disabled:opacity-40"
        >
          {busy ? "Creating…" : batch ? `Create ${form.count} codes` : "Create code"}
        </button>
      </form>

      {created && (
        <div className="mt-4 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3">
          <p className="text-xs font-bold text-emerald-400">
            Created {created.codes.length} code{created.codes.length === 1 ? "" : "s"}
          </p>
          <p className="mt-1 break-words font-mono text-xs tracking-wider text-foreground">
            {created.codes.slice(0, 12).join("  ")}
            {created.codes.length > 12 && ` … +${created.codes.length - 12} more`}
          </p>
          <button type="button" onClick={exportCreated} className="mt-2 min-h-9 rounded-full border border-border-subtle px-3 text-xs font-bold text-foreground-secondary">
            Download CSV
          </button>
        </div>
      )}
    </Card>
  );
}

// ---- List -------------------------------------------------------------------------------------

function CodeRow({ code, owner, now, onChanged }) {
  const [open, setOpen] = useState(false);
  const [redemptions, setRedemptions] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const state = codeState(code, now);

  const toggle = async () => {
    const next = !open;
    setOpen(next);
    if (next && redemptions === null) {
      const r = await adminFetchRedemptions(code.id);
      setRedemptions(r.status === "ok" ? r.redemptions : []);
    }
  };

  const setActive = async (active) => {
    setBusy(true);
    setError(null);
    const r = await adminSetCodeActive(code.id, active);
    setBusy(false);
    if (r.status !== "ok") return setError(r.error);
    onChanged(r.code);
  };

  return (
    <li className="rounded-xl border border-border-subtle bg-background">
      <button type="button" onClick={toggle} aria-expanded={open} className="flex min-h-12 w-full items-center gap-2 px-3 py-2 text-left">
        <span className="font-mono text-sm font-bold tracking-wider text-foreground">{code.code}</span>
        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${state.tone}`}>{state.label}</span>
        <span className="min-w-0 flex-1 truncate text-right text-[11px] text-muted-2">
          {code.uses}
          {code.max_uses != null ? `/${code.max_uses}` : ""} used
        </span>
      </button>
      <p className="-mt-1 px-3 pb-2 text-xs text-muted">
        {kindLabel(code.kind)} · {describeBenefit(code)}
        {owner && <> · invite from {owner.name || owner.email}</>}
      </p>
      {open && (
        <div className="border-t border-border-subtle px-3 py-2 text-xs text-muted">
          <p>Valid: {validityLine(code)}</p>
          <p>
            {code.max_uses == null ? "No use limit" : `Max ${code.max_uses} use${code.max_uses === 1 ? "" : "s"}`}
            {code.one_per_person ? " · one per person" : ""}
            {code.new_members_only ? " · new members only" : ""}
          </p>
          {code.note && <p>Note: {code.note}</p>}
          <p className="text-muted-2">Created {formatWhen(code.created_at)}{code.batch_id ? " · part of a batch" : ""}</p>

          <p className="mt-2 font-bold text-foreground-secondary">Redemptions</p>
          {redemptions === null ? (
            <p>Loading…</p>
          ) : redemptions.length === 0 ? (
            <p>Not used yet.</p>
          ) : (
            <ul className="mt-1 space-y-0.5">
              {redemptions.map((r) => (
                <li key={`${r.user_id}-${r.redeemed_at}`}>
                  <span className="text-foreground">{r.name || r.email}</span> {r.name && <span className="text-muted-2">({r.email})</span>} ·{" "}
                  {formatWhen(r.redeemed_at)}
                  {r.at_signup ? " · at signup" : ""}
                </li>
              ))}
            </ul>
          )}

          <div className="mt-2 flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => setActive(!code.active)}
              className={`min-h-9 rounded-full border px-3 text-xs font-bold disabled:opacity-50 ${
                code.active ? "border-rival-red/50 text-rival-red" : "border-emerald-500/50 text-emerald-400"
              }`}
            >
              {code.active ? "Deactivate" : "Reactivate"}
            </button>
          </div>
          {error && <p className="mt-1 text-rival-red">{error}</p>}
        </div>
      )}
    </li>
  );
}

function CodesList({ reloadKey }) {
  const [source, setSource] = useState("admin");
  const [state, setState] = useState(null);
  const [owners, setOwners] = useState({});
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("all");
  const now = useMemo(() => nowMs(), [state]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let cancelled = false;
    adminFetchCodes(source).then(async (r) => {
      if (cancelled) return;
      setState({ source, ...r });
      if (r.status === "ok" && source === "member_invite") {
        const ids = [...new Set(r.codes.map((c) => c.owner_id).filter(Boolean))];
        const o = await adminFetchOwners(ids);
        if (!cancelled && o.status === "ok") setOwners(Object.fromEntries(o.owners.map((x) => [x.owner_id, x])));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [source, reloadKey]);

  const codes = useMemo(() => {
    if (state?.status !== "ok" || state.source !== source) return [];
    const q = query.trim().toUpperCase();
    return state.codes.filter((c) => (kind === "all" || c.kind === kind) && (!q || c.code.includes(q) || (c.note || "").toUpperCase().includes(q)));
  }, [state, source, query, kind]);

  const onChanged = useCallback((updated) => {
    setState((s) => ({ ...s, codes: s.codes.map((c) => (c.id === updated.id ? updated : c)) }));
  }, []);

  return (
    <Card
      title="Codes"
      right={
        codes.length > 0 ? (
          <button
            type="button"
            onClick={() => downloadCsv(`kairos-${source === "admin" ? "codes" : "member-invites"}.csv`, codesToCsv(codes))}
            className="min-h-9 rounded-full border border-border-subtle px-3 text-xs font-bold text-foreground-secondary"
          >
            Export CSV ({codes.length})
          </button>
        ) : null
      }
    >
      <div className="flex gap-2">
        <Choice selected={source === "admin"} onClick={() => setSource("admin")}>
          Your codes
        </Choice>
        <Choice selected={source === "member_invite"} onClick={() => setSource("member_invite")}>
          Member invites
        </Choice>
      </div>
      <div className="mt-2 flex gap-2">
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search code or note" aria-label="Search codes" className={inputClass} />
        <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Type" className={`${inputClass} w-36`}>
          <option value="all">All types</option>
          {CODE_KINDS.map((k) => (
            <option key={k.id} value={k.id}>
              {k.label}
            </option>
          ))}
        </select>
      </div>

      {!state || state.source !== source ? (
        <p className="mt-4 text-center text-sm text-muted-2">Loading…</p>
      ) : state.status !== "ok" ? (
        <p className="mt-4 text-center text-sm text-rival-red">Couldn&apos;t load codes{state.error ? `: ${state.error}` : "."}</p>
      ) : codes.length === 0 ? (
        <p className="mt-4 text-center text-sm text-muted-2">{state.codes.length === 0 ? "No codes yet." : "No codes match."}</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {codes.slice(0, 300).map((c) => (
            <CodeRow key={c.id} code={c} owner={owners[c.owner_id]} now={now} onChanged={onChanged} />
          ))}
          {codes.length > 300 && <li className="text-center text-xs text-muted-2">Showing 300 of {codes.length}. Search to narrow, or export them all.</li>}
        </ul>
      )}
    </Card>
  );
}

// ---- Page -------------------------------------------------------------------------------------

export default function AdminCodes() {
  // { status, settings }
  const [settingsState, setSettingsState] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    adminFetchSettings().then((r) => {
      if (!cancelled) setSettingsState(r);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!settingsState) return <p className="mt-6 text-center text-sm text-muted-2">Loading…</p>;

  if (settingsState.status === "unavailable") {
    return (
      <div>
        <h1 className="text-lg font-extrabold text-foreground">Codes</h1>
        <div className="mt-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-500">
          The codes tables aren&apos;t set up yet. Run <code>supabase/migrations/20261225000000_access_codes.sql</code> in Supabase, then
          reopen this page. Until then signup stays open (no code needed) and no codes work.
        </div>
      </div>
    );
  }

  if (settingsState.status !== "ok" || !settingsState.settings) {
    return <p className="mt-6 text-center text-sm text-rival-red">Couldn&apos;t load code settings{settingsState.error ? `: ${settingsState.error}` : "."}</p>;
  }

  const settings = settingsState.settings;
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-extrabold text-foreground">Codes</h1>
        <p className="mt-1 text-xs text-muted">
          Signup is <span className="font-bold text-foreground">{settings.invite_only ? "invite-only" : "open to anyone"}</span>. Each member gets{" "}
          {settings.member_invites} invite code{settings.member_invites === 1 ? "" : "s"} ({settings.member_invite_days} free days each).
        </p>
      </div>
      <CreateCard settings={settings} onCreated={() => setReloadKey((n) => n + 1)} />
      <CodesList reloadKey={reloadKey} />
      <SettingsCard key={settings.updated_at} settings={settings} onSaved={(s) => setSettingsState({ status: "ok", settings: s })} />
    </div>
  );
}
