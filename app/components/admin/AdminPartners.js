"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { bizCall, formatDay } from "@/app/lib/businessClient";
import { FEATURES, FEATURE_KEYS, PLAN_PERIODS, eventFormatLabel, featureStatus, formatPlanPrice } from "@/app/lib/business";
import { formatEventLocation, formatEventWhen } from "@/app/lib/eventDisplay";

const inputClass =
  "min-h-10 w-full rounded-xl border border-border-subtle bg-background px-3 text-sm text-foreground placeholder:text-muted-3 focus:border-rival-red focus:outline-none";

const TABS = ["Approvals", "Applications", "Partners", "Suggestions", "Plans"];

function StatusPill({ status }) {
  const map = {
    active: ["Active", "bg-emerald-500/15 text-emerald-400"],
    expired: ["Expired", "bg-rival-red/15 text-rival-red"],
    off: ["Off", "bg-surface-raised text-muted"],
    pending: ["Pending", "bg-amber-500/15 text-amber-500"],
    approved: ["Approved", "bg-emerald-500/15 text-emerald-400"],
    denied: ["Denied", "bg-rival-red/15 text-rival-red"],
    new: ["New", "bg-amber-500/15 text-amber-500"],
    added: ["Added", "bg-emerald-500/15 text-emerald-400"],
    dismissed: ["Dismissed", "bg-surface-raised text-muted"],
  };
  const [label, cls] = map[status] || [status, "bg-surface-raised text-muted"];
  return <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${cls}`}>{label}</span>;
}

// Approve / reject (or deny) with an optional note to the business.
function Decision({ onDecide, approveLabel = "Approve", rejectLabel = "Reject", testId }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const go = async (decision) => {
    setBusy(true);
    await onDecide(decision, note.trim());
    setBusy(false);
  };
  return (
    <div className="mt-2 space-y-2" data-testid={testId}>
      <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} placeholder="Note to the business (optional)" className={inputClass} data-testid="decision-note" />
      <div className="flex gap-2">
        <button type="button" disabled={busy} onClick={() => go("approved")} className="btn btn-primary btn-sm flex-1" data-testid="decision-approve">
          {approveLabel}
        </button>
        <button type="button" disabled={busy} onClick={() => go("rejected")} className="btn btn-secondary btn-sm flex-1" data-testid="decision-reject">
          {rejectLabel}
        </button>
      </div>
    </div>
  );
}

// On/off plus an end date for one feature.
function FeatureControl({ feature, value, onChange }) {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border-subtle bg-background p-2">
      <label className="flex min-h-9 flex-1 items-center gap-2 text-sm font-semibold text-foreground">
        <input type="checkbox" checked={value.on} onChange={(e) => onChange({ ...value, on: e.target.checked })} className="h-5 w-5 accent-rival-red" data-testid={`grant-${feature}`} />
        {FEATURES[feature].label}
      </label>
      {value.on && (
        <label className="flex items-center gap-1.5 text-xs text-muted">
          Ends
          <input type="date" value={value.endsOn || ""} onChange={(e) => onChange({ ...value, endsOn: e.target.value })} className={`${inputClass} w-40`} data-testid={`grant-${feature}-ends`} />
        </label>
      )}
    </div>
  );
}

function ApplicationCard({ app, onAction }) {
  const [grants, setGrants] = useState(() => ({
    event_host: { on: app.wantsEventHost, endsOn: "" },
    advertiser: { on: app.wantsAdvertiser, endsOn: "" },
  }));
  const wants = [app.wantsEventHost && "Event Host", app.wantsAdvertiser && "Advertiser"].filter(Boolean).join(" + ");
  return (
    <li className="rounded-2xl border border-border-subtle bg-surface p-4" data-testid="admin-application">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-foreground">{app.businessName}</p>
          <p className="text-[11px] text-muted-2">
            {app.businessType} · {app.city || "No city"} · applied {formatDay(app.createdAt?.slice(0, 10))}
          </p>
        </div>
        <StatusPill status={app.status} />
      </div>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
        <dt className="text-muted-2">Wants</dt>
        <dd className="text-foreground-secondary">{wants}</dd>
        <dt className="text-muted-2">Contact</dt>
        <dd className="text-foreground-secondary">{app.contactName}</dd>
        <dt className="text-muted-2">Email</dt>
        <dd className="break-all text-foreground-secondary">{app.email}</dd>
        {app.phone && (
          <>
            <dt className="text-muted-2">Phone</dt>
            <dd className="text-foreground-secondary">{app.phone}</dd>
          </>
        )}
        {app.website && (
          <>
            <dt className="text-muted-2">Website</dt>
            <dd className="break-all text-foreground-secondary">{app.website}</dd>
          </>
        )}
        <dt className="text-muted-2">Agreement</dt>
        <dd className="text-foreground-secondary">v{app.agreementVersion} accepted</dd>
      </dl>
      {app.description && <p className="mt-2 whitespace-pre-line rounded-lg bg-surface-raised p-2 text-xs text-foreground-secondary">{app.description}</p>}
      {app.status === "pending" ? (
        <div className="mt-3 space-y-2">
          <p className="text-xs font-semibold text-muted">Turn on (set an end date, since payment is handled outside the app):</p>
          {FEATURE_KEYS.map((k) => (
            <FeatureControl key={k} feature={k} value={grants[k]} onChange={(v) => setGrants((g) => ({ ...g, [k]: v }))} />
          ))}
          <Decision
            testId="application-decision"
            rejectLabel="Deny"
            onDecide={(decision, note) =>
              onAction({ action: "application", id: app.id, decision: decision === "approved" ? "approved" : "denied", note, features: grants })
            }
          />
        </div>
      ) : (
        app.adminNote && <p className="mt-2 text-xs text-muted">Note: “{app.adminNote}”</p>
      )}
    </li>
  );
}

function PartnerCard({ partner, onAction }) {
  const [edit, setEdit] = useState(() =>
    Object.fromEntries(FEATURE_KEYS.map((k) => [k, { on: partner.features[k].status !== "off", endsOn: partner.features[k].endsOn || "" }]))
  );
  const [saved, setSaved] = useState(null);
  return (
    <li className="rounded-2xl border border-border-subtle bg-surface p-4" data-testid="admin-partner">
      <div className="flex items-center justify-between gap-2">
        <Link href={`/partners/${partner.id}`} className="text-sm font-bold text-foreground hover:underline">
          {partner.businessName}
        </Link>
        <span className="text-[11px] text-muted-2">{[partner.businessType, partner.city].filter(Boolean).join(" · ")}</span>
      </div>
      <div className="mt-2 space-y-2">
        {FEATURE_KEYS.map((k) => {
          const status = edit[k].on ? featureStatus({ endsOn: edit[k].endsOn || null }) : "off";
          return (
            <div key={k} className="space-y-1">
              <div className="flex items-center gap-2 text-[11px] text-muted-2">
                <StatusPill status={partner.features[k].status} />
                {partner.features[k].status !== "off" && (partner.features[k].endsOn ? `ends ${formatDay(partner.features[k].endsOn)}` : "no end date")}
              </div>
              <FeatureControl feature={k} value={edit[k]} onChange={(v) => setEdit((e) => ({ ...e, [k]: v }))} />
              {status === "expired" && <p className="text-[11px] text-rival-red">That end date has passed: the feature will be expired.</p>}
            </div>
          );
        })}
      </div>
      <button
        type="button"
        className="btn btn-secondary btn-sm mt-3 w-full"
        data-testid="partner-save"
        onClick={async () => {
          setSaved(null);
          for (const k of FEATURE_KEYS) {
            const r = await onAction({ action: "feature", userId: partner.id, feature: k, on: edit[k].on, endsOn: edit[k].endsOn || null }, { quiet: true });
            if (!r.ok) return setSaved(r.error || "Couldn't save.");
          }
          setSaved("Saved.");
          onAction(null);
        }}
      >
        Save features
      </button>
      {saved && <p className="mt-1 text-center text-[11px] text-muted">{saved}</p>}
    </li>
  );
}

function PlansEditor({ plans, onAction }) {
  const [list, setList] = useState(() => plans.map((p) => ({ ...p, price: p.priceCents == null ? "" : (p.priceCents / 100).toString() })));
  const [msg, setMsg] = useState(null);
  const update = (i, patch) => setList((l) => l.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  return (
    <div className="space-y-3" data-testid="admin-plans">
      <p className="text-xs text-muted">
        Prices for later. Members and partners see &ldquo;Payments coming soon&rdquo; until payments are added to the app.
      </p>
      {list.map((p, i) => (
        <div key={p.id} className="space-y-2 rounded-2xl border border-border-subtle bg-surface p-3">
          <input value={p.name} onChange={(e) => update(i, { name: e.target.value })} maxLength={60} placeholder="Plan name" className={inputClass} />
          <div className="grid grid-cols-2 gap-2">
            <input
              inputMode="decimal"
              value={p.price}
              onChange={(e) => update(i, { price: e.target.value })}
              placeholder="Price ($)"
              className={inputClass}
              data-testid={`plan-price-${p.id}`}
            />
            <select value={p.period} onChange={(e) => update(i, { period: e.target.value })} className={inputClass}>
              {Object.entries(PLAN_PERIODS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <input value={p.note} onChange={(e) => update(i, { note: e.target.value })} maxLength={200} placeholder="Note (optional)" className={inputClass} />
          <button type="button" onClick={() => setList((l) => l.filter((_, j) => j !== i))} className="text-xs font-semibold text-rival-red">
            Remove plan
          </button>
        </div>
      ))}
      {list.length < 8 && (
        <button
          type="button"
          onClick={() => setList((l) => [...l, { id: `plan_${Date.now().toString(36)}`, name: "", price: "", period: "month", note: "" }])}
          className="btn btn-secondary btn-sm w-full"
        >
          + Add plan
        </button>
      )}
      {msg && <p className="text-center text-xs text-muted">{msg}</p>}
      <button
        type="button"
        className="btn btn-primary w-full"
        data-testid="plans-save"
        onClick={async () => {
          const plansOut = list.map((p) => {
            const dollars = p.price.trim() === "" ? null : Number(p.price);
            return { id: p.id, name: p.name, period: p.period, note: p.note, priceCents: dollars == null || !Number.isFinite(dollars) || dollars < 0 ? null : Math.round(dollars * 100) };
          });
          const r = await onAction({ action: "plans", plans: plansOut }, { quiet: true });
          setMsg(r.ok ? `Saved: ${r.plans.map((p) => `${p.name} ${formatPlanPrice(p)}`).join(", ")}` : r.error || "Couldn't save.");
        }}
      >
        Save plan prices
      </button>
    </div>
  );
}

// Admin > Partners: the approval queue (partners' events, ads, deals), partner applications,
// partners' features with end dates, members' event suggestions, and plan prices.
export default function AdminPartners() {
  const [state, setState] = useState({ loading: true });
  const [tick, setTick] = useState(0);
  const [tab, setTab] = useState(TABS[0]);
  const [error, setError] = useState(null);

  useEffect(() => {
    let live = true;
    bizCall("/api/admin/partners").then((r) => live && setState({ loading: false, ...r }));
    return () => {
      live = false;
    };
  }, [tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);

  // Runs an admin action and reloads. `null` just reloads.
  const act = useCallback(
    async (body, { quiet = false } = {}) => {
      if (!body) return reload();
      setError(null);
      const r = await bizCall("/api/admin/partners", { method: "POST", body });
      if (!r.ok && !quiet) setError(r.error || "Couldn't save.");
      if (!quiet) reload();
      return r;
    },
    [reload]
  );

  if (state.loading) return <p className="mt-10 text-center text-sm text-muted-2">Loading…</p>;
  if (!state.ok) return <p className="mt-10 text-center text-sm text-rival-red">{state.error || "Couldn't load."}</p>;
  if (!state.available)
    return (
      <div className="mx-auto mt-10 max-w-md rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-foreground-secondary" data-testid="admin-partners-setup">
        <p className="font-bold text-foreground">Partners aren&apos;t set up yet</p>
        <p className="mt-1">{state.setup}</p>
      </div>
    );

  const { queue, applications, partners, suggestions, plans } = state;
  const queueCount = queue.events.length + queue.ads.length + queue.deals.length;
  const counts = {
    Approvals: queueCount,
    Applications: applications.filter((a) => a.status === "pending").length,
    Suggestions: suggestions.filter((s) => s.status === "new").length,
  };

  return (
    <div className="mx-auto w-full max-w-2xl px-4 pb-16 pt-4" data-testid="admin-partners">
      <h1 className="text-xl font-extrabold text-foreground">Partners</h1>
      <p className="mt-1 text-sm text-muted">Business applications, partners&apos; features, and everything waiting for your approval.</p>
      <div className="mt-4 flex flex-wrap gap-2">
        {TABS.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            aria-pressed={tab === t}
            className={`min-h-9 rounded-full border px-3 text-xs font-bold ${tab === t ? "border-rival-red bg-rival-red/15 text-rival-red" : "border-border-subtle text-muted"}`}
            data-testid={`admin-tab-${t.toLowerCase()}`}
          >
            {t}
            {counts[t] ? ` (${counts[t]})` : ""}
          </button>
        ))}
      </div>
      {error && <p className="mt-3 text-sm text-rival-red">{error}</p>}

      <div className="mt-4">
        {tab === "Approvals" && (
          <div className="space-y-6">
            {queueCount === 0 && <p className="text-sm text-muted-2">Nothing waiting for approval.</p>}
            {queue.events.length > 0 && (
              <section>
                <h2 className="text-sm font-bold text-foreground">Events ({queue.events.length})</h2>
                <ul className="mt-2 space-y-3">
                  {queue.events.map((e) => (
                    <li key={e.id} className="rounded-2xl border border-border-subtle bg-surface p-4" data-testid="queue-event">
                      <div className="flex gap-3">
                        {e.imageUrl && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={e.imageUrl} alt="" className="h-16 w-28 shrink-0 rounded-lg object-cover" />
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-bold text-foreground">{e.title}</p>
                          <p className="text-[11px] text-muted-2">
                            {eventFormatLabel(e.format) || e.type} · Hosted by {e.hostName}
                          </p>
                          <p className="text-[11px] text-muted-2">{formatEventWhen(e)}</p>
                          <p className="text-[11px] text-muted-2">{formatEventLocation(e)}</p>
                        </div>
                      </div>
                      {e.priceInfo && <p className="mt-1 text-xs text-foreground-secondary">Price: {e.priceInfo}</p>}
                      {e.description && <p className="mt-1 line-clamp-4 whitespace-pre-line text-xs text-muted">{e.description}</p>}
                      <a href={e.linkUrl} target="_blank" rel="noopener noreferrer nofollow" className="mt-1 block break-all text-xs font-semibold text-rival-red">
                        {e.linkUrl}
                      </a>
                      <Decision testId="event-decision" onDecide={(decision, note) => act({ action: "review", kind: "event", id: e.id, decision, note })} />
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {queue.ads.length > 0 && (
              <section>
                <h2 className="text-sm font-bold text-foreground">Ad banners ({queue.ads.length})</h2>
                <ul className="mt-2 space-y-3">
                  {queue.ads.map((a) => (
                    <li key={a.id} className="rounded-2xl border border-border-subtle bg-surface p-4" data-testid="queue-ad">
                      {a.imageUrl && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={a.imageUrl} alt="" className="w-full rounded-lg object-cover" style={{ aspectRatio: "3 / 1" }} />
                      )}
                      <p className="mt-2 text-sm font-bold text-foreground">{a.headline || "(no headline)"}</p>
                      <p className="text-[11px] text-muted-2">
                        {a.businessName}
                        {a.discountText ? ` · ${a.discountText}` : ""}
                      </p>
                      <a href={a.linkUrl} target="_blank" rel="noopener noreferrer nofollow" className="block break-all text-xs font-semibold text-rival-red">
                        {a.linkUrl}
                      </a>
                      <Decision testId="ad-decision" onDecide={(decision, note) => act({ action: "review", kind: "ad", id: a.id, decision, note })} />
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {queue.deals.length > 0 && (
              <section>
                <h2 className="text-sm font-bold text-foreground">Deals ({queue.deals.length})</h2>
                <ul className="mt-2 space-y-3">
                  {queue.deals.map((d) => (
                    <li key={d.id} className="rounded-2xl border border-border-subtle bg-surface p-4" data-testid="queue-deal">
                      {d.imageUrl && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={d.imageUrl} alt="" className="h-24 w-full rounded-lg object-cover" />
                      )}
                      <p className="mt-2 text-sm font-bold text-foreground">
                        {d.title} · {d.discount}
                      </p>
                      <p className="text-[11px] text-muted-2">
                        {d.businessName} · {d.category} · ends {d.expiry}
                        {d.location ? ` · ${d.location}` : ""}
                      </p>
                      {d.promoCode && <p className="text-xs text-foreground-secondary">Code: {d.promoCode}</p>}
                      {d.redeemUrl && (
                        <a href={d.redeemUrl} target="_blank" rel="noopener noreferrer nofollow" className="block break-all text-xs font-semibold text-rival-red">
                          {d.redeemUrl}
                        </a>
                      )}
                      {d.description && <p className="mt-1 text-xs text-muted">{d.description}</p>}
                      <Decision testId="deal-decision" onDecide={(decision, note) => act({ action: "review", kind: "deal", id: d.id, decision, note })} />
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        )}

        {tab === "Applications" && (
          <ul className="space-y-3">
            {applications.length === 0 && <p className="text-sm text-muted-2">No applications yet. Businesses apply at /partner.</p>}
            {[...applications]
              .sort((a, b) => (a.status === "pending") - (b.status === "pending") || 0)
              .reverse()
              .map((a) => (
                <ApplicationCard key={a.id} app={a} onAction={act} />
              ))}
          </ul>
        )}

        {tab === "Partners" && (
          <ul className="space-y-3">
            {partners.length === 0 && <p className="text-sm text-muted-2">No partners yet. Approving an application makes one.</p>}
            {partners.map((p) => (
              <PartnerCard key={`${p.id}-${JSON.stringify(p.features)}`} partner={p} onAction={act} />
            ))}
          </ul>
        )}

        {tab === "Suggestions" && (
          <ul className="space-y-2" data-testid="admin-suggestions">
            {suggestions.length === 0 && <p className="text-sm text-muted-2">No suggestions yet. Members suggest events from Explore.</p>}
            {suggestions.map((s) => (
              <li key={s.id} className="rounded-2xl border border-border-subtle bg-surface p-3" data-testid="admin-suggestion">
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-foreground">{s.name}</p>
                    <p className="text-[11px] text-muted-2">
                      {formatDay(s.date)} · {s.location}
                      {s.suggestedBy ? ` · from ${s.suggestedBy}` : ""}
                    </p>
                    {s.link && (
                      <a href={s.link} target="_blank" rel="noopener noreferrer nofollow" className="block break-all text-xs font-semibold text-rival-red">
                        {s.link}
                      </a>
                    )}
                  </div>
                  <StatusPill status={s.status} />
                </div>
                <div className="mt-2 flex gap-2">
                  {s.status !== "added" && (
                    <button type="button" onClick={() => act({ action: "suggestion", id: s.id, status: "added" })} className="btn btn-secondary btn-sm flex-1">
                      Mark added
                    </button>
                  )}
                  {s.status !== "dismissed" && (
                    <button type="button" onClick={() => act({ action: "suggestion", id: s.id, status: "dismissed" })} className="btn btn-secondary btn-sm flex-1">
                      Dismiss
                    </button>
                  )}
                  <Link href="/explore/events/new" className="btn btn-secondary btn-sm flex-1">
                    Post it
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        )}

        {tab === "Plans" && <PlansEditor plans={plans} onAction={act} />}
      </div>
    </div>
  );
}
