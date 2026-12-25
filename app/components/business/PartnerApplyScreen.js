"use client";

import { useState } from "react";
import Link from "next/link";
import TopBar from "@/app/components/TopBar";
import BottomNav from "@/app/components/BottomNav";
import { useAuth } from "@/app/lib/AuthContext";
import { bizCall, formatDay, usePartner } from "@/app/lib/businessClient";
import { BUSINESS_TYPES, FEATURES, FEATURE_KEYS } from "@/app/lib/business";
import { AGREEMENT_VERSIONS, DOCUMENT_INFO } from "@/app/lib/legal/agreements";

const inputClass =
  "min-h-11 w-full rounded-xl border border-border-subtle bg-surface px-3 text-sm text-foreground placeholder:text-muted-3 focus:border-rival-red focus:outline-none";

const PERKS = {
  event_host: ["Post competitions, races and fitness events", "“Hosted by” label and your partner profile", "See views and shares for your events"],
  advertiser: ["Ad banners on the Kairos home screen", "Deals on Explore", "Reviewed by Kairos before they go live"],
};

function PlanCards() {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {FEATURE_KEYS.map((k) => (
        <div key={k} className="rounded-2xl border border-border-subtle bg-surface p-4" data-testid={`plan-${k}`}>
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-base font-extrabold text-foreground">{FEATURES[k].label}</h3>
            <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-500">
              Payments coming soon
            </span>
          </div>
          <ul className="mt-2 space-y-1 text-xs text-muted">
            {PERKS[k].map((p) => (
              <li key={p}>✓ {p}</li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

function Field({ label, children, hint }) {
  return (
    <label className="block">
      <span className="text-xs font-medium text-muted">{label}</span>
      <span className="mt-1 block">{children}</span>
      {hint && <span className="mt-1 block text-[11px] text-muted-2">{hint}</span>}
    </label>
  );
}

function ApplicationForm({ onDone }) {
  const { user } = useAuth();
  const [f, setF] = useState({
    businessName: user?.businessName || "",
    contactName: "",
    email: user?.email || "",
    phone: "",
    website: "",
    city: "",
    businessType: "",
    wantsEventHost: false,
    wantsAdvertiser: false,
    description: "",
  });
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));
  const ready =
    f.businessName.trim() && f.contactName.trim() && f.email.trim() && f.businessType && (f.wantsEventHost || f.wantsAdvertiser) && agree;

  const submit = async (e) => {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    const r = await bizCall("/api/business", {
      method: "POST",
      body: { action: "apply", ...f, acceptAgreement: agree, agreementVersion: AGREEMENT_VERSIONS.sponsor },
    });
    setBusy(false);
    if (r.ok) onDone();
    else setError(r.error || "Couldn't send it. Try again.");
  };

  return (
    <form onSubmit={submit} className="space-y-3" data-testid="partner-form">
      <Field label="Business name">
        <input value={f.businessName} onChange={set("businessName")} maxLength={120} className={inputClass} data-testid="pa-business" />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Contact name">
          <input value={f.contactName} onChange={set("contactName")} maxLength={120} className={inputClass} data-testid="pa-contact" />
        </Field>
        <Field label="Phone">
          <input type="tel" value={f.phone} onChange={set("phone")} maxLength={40} className={inputClass} data-testid="pa-phone" />
        </Field>
      </div>
      <Field label="Email">
        <input type="email" value={f.email} onChange={set("email")} maxLength={200} className={inputClass} data-testid="pa-email" />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Website">
          <input type="url" value={f.website} onChange={set("website")} maxLength={300} placeholder="https://…" className={inputClass} data-testid="pa-website" />
        </Field>
        <Field label="City">
          <input value={f.city} onChange={set("city")} maxLength={120} className={inputClass} data-testid="pa-city" />
        </Field>
      </div>
      <Field label="Business type">
        <select value={f.businessType} onChange={set("businessType")} className={inputClass} data-testid="pa-type">
          <option value="">Choose…</option>
          {BUSINESS_TYPES.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      </Field>
      <fieldset>
        <legend className="text-xs font-medium text-muted">What do you want to do?</legend>
        <div className="mt-1 grid gap-2">
          {[
            ["wantsEventHost", "event_host"],
            ["wantsAdvertiser", "advertiser"],
          ].map(([key, feature]) => (
            <label key={key} className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border border-border-subtle bg-surface px-3">
              <input type="checkbox" checked={f[key]} onChange={set(key)} className="h-5 w-5 accent-rival-red" data-testid={`pa-${feature}`} />
              <span>
                <span className="block text-sm font-bold text-foreground">{FEATURES[feature].label}</span>
                <span className="block text-[11px] text-muted-2">{FEATURES[feature].hint}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <Field label="Tell us about your business" hint="A few sentences: what you do and what you'd post.">
        <textarea value={f.description} onChange={set("description")} maxLength={1000} rows={3} className={`${inputClass} py-2.5`} data-testid="pa-description" />
      </Field>
      <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border-subtle bg-surface p-3">
        <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-rival-red" data-testid="pa-agree" />
        <span className="text-xs text-foreground-secondary">
          I agree to the{" "}
          <Link href={DOCUMENT_INFO.sponsor.href} target="_blank" className="font-semibold text-rival-red underline">
            {DOCUMENT_INFO.sponsor.title}
          </Link>{" "}
          (version {AGREEMENT_VERSIONS.sponsor}) on behalf of this business.
        </span>
      </label>
      {error && <p className="text-xs text-rival-red">{error}</p>}
      <button type="submit" disabled={!ready || busy} className="btn btn-primary w-full" data-testid="pa-submit">
        {busy ? "Sending…" : "Apply"}
      </button>
    </form>
  );
}

// "Become a Kairos partner": what partners get, then the application (or where it stands).
export default function PartnerApplyScreen() {
  const { loading, data, error, reload } = usePartner();
  const [reapply, setReapply] = useState(false);
  const app = data?.application;
  const isPartner = Boolean(data && FEATURE_KEYS.some((k) => data.features?.[k]?.status === "active"));

  let body;
  if (loading) body = <p className="text-center text-sm text-muted-2">Loading…</p>;
  else if (error) body = <p className="text-center text-sm text-rival-red">{error}</p>;
  else if (!data.available) body = <p className="rounded-xl border border-border-subtle bg-surface p-4 text-center text-sm text-muted">Kairos partners are on the way. Check back soon.</p>;
  else if (isPartner)
    body = (
      <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-center" data-testid="partner-approved">
        <p className="text-sm font-bold text-foreground">You&apos;re a Kairos partner.</p>
        <Link href="/business" className="btn btn-primary mt-3 inline-flex">
          Go to your partner area
        </Link>
      </div>
    );
  else if (app?.status === "pending")
    body = (
      <div className="rounded-2xl border border-border-subtle bg-surface p-4 text-center" data-testid="partner-pending">
        <p className="text-2xl" aria-hidden="true">⏳</p>
        <p className="mt-1 text-sm font-bold text-foreground">Application received</p>
        <p className="mt-1 text-xs text-muted">
          {app.businessName} · sent {formatDay(app.createdAt?.slice(0, 10))}. Kairos will review it and you&apos;ll get a notification.
        </p>
      </div>
    );
  else if (app && !reapply && (app.status === "denied" || app.status === "approved"))
    body = (
      <div className="rounded-2xl border border-border-subtle bg-surface p-4 text-center" data-testid="partner-denied">
        <p className="text-sm font-bold text-foreground">{app.status === "denied" ? "Your application wasn't approved" : "Your partner access has ended"}</p>
        {app.adminNote && <p className="mt-1 text-xs text-muted">“{app.adminNote}”</p>}
        <button type="button" onClick={() => setReapply(true)} className="btn btn-secondary mt-3">
          Apply again
        </button>
      </div>
    );
  else body = <ApplicationForm onDone={reload} />;

  return (
    <div className="flex min-h-screen flex-1 flex-col bg-background">
      <TopBar />
      <main className="mx-auto w-full max-w-md flex-1 space-y-5 px-4 pb-24 pt-5">
        <div>
          <h1 className="text-xl font-extrabold text-foreground">Become a Kairos partner</h1>
          <p className="mt-1 text-sm text-muted">
            Gyms, race organizers, studios and brands: reach athletes who train and compete. Every partner is approved by Kairos.
          </p>
        </div>
        <PlanCards />
        {body}
      </main>
      <BottomNav />
    </div>
  );
}
