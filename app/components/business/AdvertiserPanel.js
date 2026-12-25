"use client";

import { useCallback, useEffect, useState } from "react";
import ImageCropper from "@/app/components/shop/ImageCropper";
import { useAuth } from "@/app/lib/AuthContext";
import { bizCall, formatDay } from "@/app/lib/businessClient";
import { dealCategories } from "@/app/lib/exploreSeedData";
import { isHttpsUrl, todayUtc } from "@/app/lib/business";
import { uploadShopImage } from "@/app/lib/shop/shopData";

const inputClass =
  "min-h-11 w-full rounded-xl border border-border-subtle bg-surface px-3 text-sm text-foreground placeholder:text-muted-3 focus:border-rival-red focus:outline-none";

const REVIEW = {
  pending: ["Waiting for approval", "bg-amber-500/15 text-amber-500"],
  approved: ["Live", "bg-emerald-500/15 text-emerald-400"],
  rejected: ["Not approved", "bg-rival-red/15 text-rival-red"],
};

function Badge({ status, expired }) {
  const [label, cls] = expired ? ["Ended", "bg-surface-raised text-muted"] : REVIEW[status] || REVIEW.pending;
  return <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${cls}`}>{label}</span>;
}

function Field({ label, children }) {
  return (
    <label className="block">
      <span className="text-xs font-medium text-muted">{label}</span>
      <span className="mt-1 block">{children}</span>
    </label>
  );
}

// One form for both: an ad banner (1200x400 image, headline, offer, link) or an Explore deal.
function ItemForm({ kind, initial, onDone, onCancel }) {
  const { user } = useAuth();
  const isAd = kind === "ad";
  const [f, setF] = useState(() =>
    isAd
      ? { headline: initial?.headline || "", discountText: initial?.discountText || "", linkUrl: initial?.linkUrl || "" }
      : {
          title: initial?.title || "",
          discount: initial?.discount || "",
          category: initial?.category || "",
          location: initial?.location || "",
          expiresOn: initial?.expiresOn || "",
          promoCode: initial?.promoCode || "",
          linkUrl: initial?.redeemUrl || "",
          description: initial?.description || "",
        }
  );
  const [image, setImage] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const hasImage = Boolean(image || initial?.imageUrl);
  const ready = isAd
    ? hasImage && isHttpsUrl(f.linkUrl)
    : f.title.trim() && f.discount.trim() && f.category && f.expiresOn >= todayUtc() && (f.promoCode.trim() || isHttpsUrl(f.linkUrl));

  const submit = async (e) => {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    let imageUrl = initial?.imageUrl || null;
    if (image?.blob) {
      try {
        imageUrl = await uploadShopImage(user.id, image.blob);
      } catch (err) {
        setBusy(false);
        return setError(err.message || "Couldn't upload the image. Try again.");
      }
    }
    const r = await bizCall("/api/business/promos", { method: "POST", body: { kind, id: initial?.id, ...f, imageUrl } });
    setBusy(false);
    if (r.ok) onDone();
    else setError(r.error || "Couldn't send it. Try again.");
  };

  return (
    <form onSubmit={submit} className="space-y-3" data-testid={`${kind}-form`}>
      <button type="button" onClick={onCancel} className="text-sm font-semibold text-muted hover:text-foreground">
        ← Ads &amp; deals
      </button>
      <h2 className="text-base font-bold text-foreground">{initial ? "Edit" : "New"} {isAd ? "ad banner" : "deal"}</h2>
      {initial?.imageUrl && !image && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={initial.imageUrl} alt="Current image" className="w-full rounded-xl object-cover" style={{ aspectRatio: isAd ? "3 / 1" : "1200 / 630" }} />
      )}
      <ImageCropper
        label={isAd ? "Banner image (shows on the home screen)" : "Deal image (optional)"}
        outputWidth={1200}
        outputHeight={isAd ? 400 : 630}
        shape="rounded"
        onCropped={(blob, preview) => setImage({ blob, preview })}
      />
      {image && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={image.preview} alt="Preview" className="w-full rounded-xl object-cover" style={{ aspectRatio: isAd ? "3 / 1" : "1200 / 630" }} />
      )}
      {isAd ? (
        <>
          <Field label="Headline (optional)">
            <input value={f.headline} onChange={set("headline")} maxLength={80} className={inputClass} data-testid="ad-headline" />
          </Field>
          <Field label="Offer text (optional)">
            <input value={f.discountText} onChange={set("discountText")} maxLength={40} placeholder="e.g. 20% off" className={inputClass} />
          </Field>
          <Field label="Link">
            <input type="url" value={f.linkUrl} onChange={set("linkUrl")} maxLength={1000} placeholder="https://…" className={inputClass} data-testid="ad-link" />
          </Field>
        </>
      ) : (
        <>
          <Field label="Title">
            <input value={f.title} onChange={set("title")} maxLength={120} className={inputClass} data-testid="deal-title" />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Offer">
              <input value={f.discount} onChange={set("discount")} maxLength={60} placeholder="20% off" className={inputClass} data-testid="deal-discount" />
            </Field>
            <Field label="Ends on">
              <input type="date" value={f.expiresOn} onChange={set("expiresOn")} className={inputClass} data-testid="deal-ends" />
            </Field>
          </div>
          <Field label="Category">
            <select value={f.category} onChange={set("category")} className={inputClass} data-testid="deal-category">
              <option value="">Choose…</option>
              {dealCategories.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </Field>
          <Field label="Where (optional)">
            <input value={f.location} onChange={set("location")} maxLength={120} placeholder="City, or Online" className={inputClass} />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Promo code">
              <input value={f.promoCode} onChange={set("promoCode")} maxLength={40} className={inputClass} data-testid="deal-code" />
            </Field>
            <Field label="Link">
              <input type="url" value={f.linkUrl} onChange={set("linkUrl")} maxLength={1000} placeholder="https://…" className={inputClass} />
            </Field>
          </div>
          <Field label="Details (optional)">
            <textarea value={f.description} onChange={set("description")} maxLength={1000} rows={3} className={`${inputClass} py-2.5`} />
          </Field>
        </>
      )}
      <p className="text-[11px] text-muted-2">Kairos reviews every {isAd ? "ad" : "deal"} before members see it. Changes are reviewed again. No product sales through Kairos.</p>
      {error && <p className="text-xs text-rival-red">{error}</p>}
      <button type="submit" disabled={!ready || busy} className="btn btn-primary w-full" data-testid={`${kind}-submit`}>
        {busy ? "Sending…" : "Send for approval"}
      </button>
    </form>
  );
}

// Advertiser > Ads & deals.
export default function AdvertiserPanel({ feature, canSubmit }) {
  const [state, setState] = useState({ loading: true, ads: [], deals: [], error: null });
  const [tick, setTick] = useState(0);
  const [editing, setEditing] = useState(null); // { kind, item? }
  const [notice, setNotice] = useState(null);
  const active = feature.status === "active";
  const canEdit = active && canSubmit;

  useEffect(() => {
    let live = true;
    bizCall("/api/business/promos").then((r) => {
      if (live) setState({ loading: false, ads: r.ads || [], deals: r.deals || [], error: r.ok ? null : r.error || "Couldn't load." });
    });
    return () => {
      live = false;
    };
  }, [tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);

  if (editing) {
    return (
      <ItemForm
        kind={editing.kind}
        initial={editing.item}
        onCancel={() => setEditing(null)}
        onDone={() => {
          setEditing(null);
          setNotice("Sent for approval. You'll get a notification when Kairos reviews it.");
          reload();
        }}
      />
    );
  }

  const remove = async (kind, item) => {
    if (!window.confirm("Take this down?")) return;
    await bizCall("/api/business/promos", { method: "DELETE", body: { kind, id: item.id } });
    reload();
  };

  const row = (kind, item, title, sub, expired) => (
    <li key={item.id} className="rounded-2xl border border-border-subtle bg-surface p-3" data-testid={`${kind}-row`}>
      <div className="flex items-start gap-3">
        {item.imageUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={item.imageUrl} alt="" className="h-12 w-20 shrink-0 rounded-lg object-cover" />
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold text-foreground">{title}</p>
          <p className="truncate text-[11px] text-muted-2">{sub}</p>
        </div>
        <Badge status={item.reviewStatus} expired={expired} />
      </div>
      {item.reviewNote && <p className="mt-2 rounded-lg bg-surface-raised px-2.5 py-1.5 text-xs text-foreground-secondary">Kairos: “{item.reviewNote}”</p>}
      <div className="mt-2 flex gap-2">
        {canEdit && (
          <button type="button" onClick={() => setEditing({ kind, item })} className="btn btn-secondary btn-sm flex-1">
            Edit
          </button>
        )}
        <button type="button" onClick={() => remove(kind, item)} className="btn btn-secondary btn-sm flex-1 text-rival-red">
          Take down
        </button>
      </div>
    </li>
  );

  return (
    <div className="space-y-4" data-testid="advertiser-panel">
      {!active && (
        <p className="rounded-xl border border-rival-red/30 bg-rival-red/10 p-3 text-xs text-foreground-secondary">
          Your Advertiser access ended on {formatDay(feature.endsOn)}, so your ads and deals aren&apos;t showing. Contact Kairos to renew.
        </p>
      )}
      {notice && <p className="rounded-xl bg-emerald-500/10 p-3 text-xs font-semibold text-emerald-400" data-testid="promo-notice">{notice}</p>}
      {canEdit && (
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => setEditing({ kind: "ad" })} className="btn btn-primary" data-testid="new-ad">
            + Ad banner
          </button>
          <button type="button" onClick={() => setEditing({ kind: "deal" })} className="btn btn-primary" data-testid="new-deal">
            + Deal
          </button>
        </div>
      )}
      {state.loading ? (
        <p className="text-center text-sm text-muted-2">Loading…</p>
      ) : state.error ? (
        <p className="text-center text-sm text-rival-red">{state.error}</p>
      ) : (
        <>
          <section>
            <h3 className="text-sm font-bold text-foreground">Ad banners</h3>
            {state.ads.length === 0 ? (
              <p className="mt-1 text-xs text-muted-2">None yet. Approved banners rotate on the Kairos home screen.</p>
            ) : (
              <ul className="mt-2 space-y-2">{state.ads.map((a) => row("ad", a, a.headline || "Ad banner", a.linkUrl, false))}</ul>
            )}
          </section>
          <section>
            <h3 className="text-sm font-bold text-foreground">Deals</h3>
            {state.deals.length === 0 ? (
              <p className="mt-1 text-xs text-muted-2">None yet. Approved deals show on Explore &gt; Deals.</p>
            ) : (
              <ul className="mt-2 space-y-2">
                {state.deals.map((d) => row("deal", d, d.title, `${d.discount} · ends ${d.expiry}`, d.expiresOn < todayUtc()))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
