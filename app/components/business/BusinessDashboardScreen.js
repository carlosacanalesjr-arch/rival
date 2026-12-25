"use client";

import { useState } from "react";
import Link from "next/link";
import SegmentedControl from "@/app/components/explore/SegmentedControl";
import ImageCropper from "@/app/components/shop/ImageCropper";
import HostEventsPanel from "@/app/components/business/HostEventsPanel";
import AdvertiserPanel from "@/app/components/business/AdvertiserPanel";
import { useAuth } from "@/app/lib/AuthContext";
import { initials, bizCall, formatDay, usePartner } from "@/app/lib/businessClient";
import { FEATURES, FEATURE_KEYS } from "@/app/lib/business";
import { DOCUMENT_INFO } from "@/app/lib/legal/agreements";
import { uploadShopImage } from "@/app/lib/shop/shopData";

const inputClass =
  "min-h-11 w-full rounded-xl border border-border-subtle bg-surface px-3 text-sm text-foreground placeholder:text-muted-3 focus:border-rival-red focus:outline-none";

export function FeatureBadge({ feature }) {
  if (feature.status === "off") return null;
  const active = feature.status === "active";
  return (
    <span
      className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${active ? "bg-emerald-500/15 text-emerald-400" : "bg-rival-red/15 text-rival-red"}`}
    >
      {active ? (feature.endsOn ? `Active until ${formatDay(feature.endsOn)}` : "Active") : `Expired ${formatDay(feature.endsOn)}`}
    </span>
  );
}

function AgreementBanner({ onAccepted }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  return (
    <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4" data-testid="agreement-banner">
      <p className="text-sm font-bold text-foreground">The {DOCUMENT_INFO.sponsor.title} was updated</p>
      <p className="mt-1 text-xs text-muted">
        Read the{" "}
        <Link href={DOCUMENT_INFO.sponsor.href} target="_blank" className="font-semibold text-rival-red underline">
          new version
        </Link>{" "}
        and accept it to keep submitting events, ads and deals.
      </p>
      {error && <p className="mt-2 text-xs text-rival-red">{error}</p>}
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          const r = await bizCall("/api/business", { method: "POST", body: { action: "accept_agreement" } });
          setBusy(false);
          if (r.ok) onAccepted();
          else setError(r.error || "Couldn't save. Try again.");
        }}
        className="btn btn-primary btn-sm mt-3"
      >
        {busy ? "Saving…" : "I agree"}
      </button>
    </div>
  );
}

function ProfilePanel({ profile, onSaved }) {
  const { user } = useAuth();
  const [f, setF] = useState({ businessName: profile.businessName, about: profile.about, website: profile.website, city: profile.city });
  const [logo, setLogo] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    let logoUrl;
    if (logo?.blob) {
      try {
        logoUrl = await uploadShopImage(user.id, logo.blob);
      } catch (err) {
        setBusy(false);
        return setMsg({ error: err.message || "Couldn't upload the logo. Try again." });
      }
    }
    const r = await bizCall("/api/business", { method: "POST", body: { action: "profile", ...f, ...(logoUrl ? { logoUrl } : {}) } });
    setBusy(false);
    if (!r.ok) return setMsg({ error: r.error || "Couldn't save." });
    setLogo(null);
    setMsg({ ok: "Saved." });
    onSaved();
  };

  const shownLogo = logo?.preview || profile.logoUrl;
  return (
    <form onSubmit={save} className="space-y-3" data-testid="profile-panel">
      <div className="flex items-center gap-3">
        <span className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-surface-raised text-lg font-extrabold text-muted">
          {shownLogo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={shownLogo} alt="" className="h-full w-full object-cover" />
          ) : (
            initials(f.businessName)
          )}
        </span>
        <div className="min-w-0 flex-1">
          <ImageCropper label="Logo" outputWidth={400} outputHeight={400} shape="rounded" onCropped={(blob, preview) => setLogo({ blob, preview })} />
        </div>
      </div>
      <label className="block">
        <span className="text-xs font-medium text-muted">Business name</span>
        <input value={f.businessName} onChange={set("businessName")} maxLength={120} className={`${inputClass} mt-1`} />
      </label>
      <label className="block">
        <span className="text-xs font-medium text-muted">About</span>
        <textarea value={f.about} onChange={set("about")} maxLength={2000} rows={4} className={`${inputClass} mt-1 py-2.5`} data-testid="profile-about" />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="block">
          <span className="text-xs font-medium text-muted">Website</span>
          <input type="url" value={f.website} onChange={set("website")} maxLength={300} className={`${inputClass} mt-1`} />
        </label>
        <label className="block">
          <span className="text-xs font-medium text-muted">City</span>
          <input value={f.city} onChange={set("city")} maxLength={120} className={`${inputClass} mt-1`} />
        </label>
      </div>
      {msg?.error && <p className="text-xs text-rival-red">{msg.error}</p>}
      {msg?.ok && <p className="text-xs font-semibold text-emerald-400">{msg.ok}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={busy} className="btn btn-primary flex-1" data-testid="profile-save">
          {busy ? "Saving…" : "Save profile"}
        </button>
        <Link href={`/partners/${profile.id}`} className="btn btn-secondary flex-1" data-testid="profile-view">
          View page
        </Link>
      </div>
    </form>
  );
}

// The partner area (/business): where an application stands, and for approved partners their
// features (each with its end date), My events (Event Host), Ads & deals (Advertiser) and profile.
export default function BusinessDashboardScreen() {
  const { loading, data, error, reload } = usePartner();
  const [tab, setTab] = useState(null);

  if (loading) return <p className="mt-10 text-center text-sm text-muted-2">Loading…</p>;
  if (error) return <p className="mt-10 text-center text-sm text-rival-red">{error}</p>;
  if (!data.available) return <p className="mt-10 text-center text-sm text-muted">Kairos partners are on the way. Check back soon.</p>;

  const { profile, features, agreement, application } = data;
  if (!profile) {
    return (
      <div className="mt-6 space-y-3 text-center" data-testid="business-not-partner">
        <h1 className="text-xl font-extrabold text-foreground">Kairos for business</h1>
        <p className="text-sm text-muted">
          {application?.status === "pending"
            ? "Your partner application is waiting for review. You'll get a notification."
            : "Host events and advertise to athletes on Kairos. Every partner is approved by Kairos."}
        </p>
        <Link href="/partner" className="btn btn-primary inline-flex">
          {application?.status === "pending" ? "View application" : "Become a Kairos partner"}
        </Link>
      </div>
    );
  }

  const tabs = [
    ...(features.event_host.status !== "off" ? ["My events"] : []),
    ...(features.advertiser.status !== "off" ? ["Ads & deals"] : []),
    "Profile",
  ];
  const current = tabs.includes(tab) ? tab : tabs[0];
  const anyActive = FEATURE_KEYS.some((k) => features[k].status === "active");

  return (
    <div className="space-y-4" data-testid="business-dashboard">
      <div>
        <h1 className="text-xl font-extrabold text-foreground">{profile.businessName}</h1>
        <div className="mt-2 flex flex-wrap gap-2">
          {FEATURE_KEYS.filter((k) => features[k].status !== "off").map((k) => (
            <span key={k} className="flex items-center gap-1.5 text-xs font-semibold text-foreground-secondary" data-testid={`feature-${k}`}>
              {FEATURES[k].label} <FeatureBadge feature={features[k]} />
            </span>
          ))}
        </div>
        {!anyActive && (
          <p className="mt-2 rounded-xl border border-rival-red/30 bg-rival-red/10 p-3 text-xs text-foreground-secondary" data-testid="business-expired">
            Your partner access has ended. Contact Kairos to renew. Payments in the app are coming soon.
          </p>
        )}
      </div>
      {anyActive && !agreement.current && <AgreementBanner onAccepted={reload} />}
      <SegmentedControl options={tabs} selected={current} onSelect={setTab} />
      {current === "My events" && <HostEventsPanel feature={features.event_host} businessName={profile.businessName} canSubmit={agreement.current} />}
      {current === "Ads & deals" && <AdvertiserPanel feature={features.advertiser} canSubmit={agreement.current} />}
      {current === "Profile" && <ProfilePanel key={profile.businessName + profile.about} profile={profile} onSaved={reload} />}
    </div>
  );
}
