"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import TopBar from "@/app/components/TopBar";
import BottomNav from "@/app/components/BottomNav";
import SegmentedControl from "@/app/components/explore/SegmentedControl";
import ImageCropper from "@/app/components/shop/ImageCropper";
import { useAuth } from "@/app/lib/AuthContext";
import { authFetch } from "@/app/lib/authFetch";
import {
  deleteAd,
  deleteProduct,
  fetchManagedAds,
  fetchManagedProducts,
  removeShopImage,
  saveAd,
  saveProduct,
  uploadShopImage,
} from "@/app/lib/shop/shopData";
import { canSellInShop, formatUsd } from "@/app/lib/shop/shopConfig";

const SEGMENTS = ["Products", "Ad banner", "Check a code"];
const inputClass =
  "w-full rounded-xl border border-border-subtle bg-surface px-3 py-2.5 text-sm text-foreground placeholder:text-muted-3 focus:border-rival-red focus:outline-none";

function Field({ label, hint, children }) {
  return (
    <label className="block">
      <span className="text-xs font-bold text-foreground-secondary">{label}</span>
      <div className="mt-1">{children}</div>
      {hint && <span className="mt-1 block text-[11px] text-muted-2">{hint}</span>}
    </label>
  );
}

const optionalLink = (v) => {
  const t = v.trim();
  if (!t) return { value: null };
  if (!/^https:\/\/\S+\.\S+/.test(t)) return { error: "Links must start with https://" };
  return { value: t };
};

function errorText(err) {
  console.error(err);
  if (err?.code === "42501" || /row-level security/i.test(err?.message || "")) return "You don't have permission to do that.";
  return err?.message || "Something went wrong. Try again.";
}

function Thumb({ url, wide = false }) {
  return (
    <span
      className={`relative shrink-0 overflow-hidden rounded-lg bg-surface-raised ${wide ? "h-10 w-[120px]" : "h-12 w-12"}`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {url && <img src={url} alt="" className="absolute inset-0 h-full w-full object-cover" />}
    </span>
  );
}

function RowActions({ item, onEdit, onToggle, onDelete }) {
  return (
    <div className="flex shrink-0 gap-1.5">
      {onEdit && (
        <button onClick={() => onEdit(item)} className="rounded-full border border-border-subtle px-2.5 py-1 text-[11px] font-bold text-foreground">
          Edit
        </button>
      )}
      <button onClick={() => onToggle(item)} className="rounded-full border border-border-subtle px-2.5 py-1 text-[11px] font-bold text-foreground">
        {item.active ? "Hide" : "Show"}
      </button>
      <button
        onClick={() => window.confirm("Delete this for good?") && onDelete(item)}
        className="rounded-full border border-rival-red/40 px-2.5 py-1 text-[11px] font-bold text-rival-red"
      >
        Delete
      </button>
    </div>
  );
}

// ---- Products ---------------------------------------------------------------------------------

const emptyProduct = (user) => ({ business_name: user.businessName || "", name: "", price: "", description: "", link_url: "" });

function ProductsPanel({ user }) {
  const [items, setItems] = useState(null);
  const [editing, setEditing] = useState(null); // product being edited, or null for new
  const [form, setForm] = useState(() => emptyProduct(user));
  const [image, setImage] = useState(null); // { blob, preview }
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);

  const load = useCallback(() => fetchManagedProducts(user).then(setItems).catch((e) => setMessage(errorText(e))), [user]);
  useEffect(() => {
    load();
  }, [load]);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const reset = () => {
    setEditing(null);
    setForm(emptyProduct(user));
    setImage(null);
  };
  const edit = (p) => {
    setEditing(p);
    setImage(null);
    setMessage(null);
    setForm({
      business_name: p.business_name,
      name: p.name,
      price: (p.price_cents / 100).toFixed(2),
      description: p.description || "",
      link_url: p.link_url || "",
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const submit = async (e) => {
    e.preventDefault();
    setMessage(null);
    const price = Math.round(Number(form.price) * 100);
    const link = optionalLink(form.link_url);
    if (!form.business_name.trim() || !form.name.trim()) return setMessage("Add the business name and product name.");
    if (!Number.isFinite(price) || price <= 0) return setMessage("Enter a price, like 24.99.");
    if (link.error) return setMessage(link.error);
    if (!editing && !image) return setMessage("Add a product image.");

    setBusy(true);
    try {
      const imageUrl = image ? await uploadShopImage(user.id, image.blob) : editing?.image_url || null;
      const saved = await saveProduct(
        {
          business_name: form.business_name.trim(),
          name: form.name.trim(),
          price_cents: price,
          description: form.description.trim() || null,
          link_url: link.value,
          image_url: imageUrl,
        },
        editing?.id
      );
      if (image && editing?.image_url) removeShopImage(editing.image_url);
      setItems((list) => [saved, ...(list || []).filter((p) => p.id !== saved.id)]);
      setMessage(editing ? "Product updated." : "Product added to the Shop.");
      reset();
    } catch (err) {
      setMessage(errorText(err));
    }
    setBusy(false);
  };

  const toggle = async (p) => {
    try {
      const saved = await saveProduct({ active: !p.active }, p.id);
      setItems((list) => list.map((x) => (x.id === saved.id ? saved : x)));
    } catch (err) {
      setMessage(errorText(err));
    }
  };
  const remove = async (p) => {
    try {
      await deleteProduct(p);
      setItems((list) => list.filter((x) => x.id !== p.id));
      if (editing?.id === p.id) reset();
    } catch (err) {
      setMessage(errorText(err));
    }
  };

  return (
    <div>
      <form onSubmit={submit} className="space-y-4 rounded-2xl border border-border-subtle bg-surface p-4">
        <p className="text-sm font-extrabold text-foreground">{editing ? "Edit product" : "Add a product"}</p>
        <div>
          <span className="text-xs font-bold text-foreground-secondary">Product image</span>
          <div className="mt-1 flex items-start gap-3">
            {(image?.preview || editing?.image_url) && <Thumb url={image?.preview || editing.image_url} />}
            <div className="min-w-0 flex-1">
              <ImageCropper label="Image" outputWidth={800} outputHeight={800} onCropped={(blob, preview) => setImage({ blob, preview })} />
            </div>
          </div>
        </div>
        <Field label="Business name">
          <input className={inputClass} value={form.business_name} onChange={set("business_name")} maxLength={80} />
        </Field>
        <Field label="Product name">
          <input className={inputClass} value={form.name} onChange={set("name")} maxLength={120} />
        </Field>
        <Field label="Price (USD)">
          <input className={inputClass} value={form.price} onChange={set("price")} inputMode="decimal" placeholder="24.99" />
        </Field>
        <Field label="Description (optional)">
          <textarea className={inputClass} value={form.description} onChange={set("description")} maxLength={500} rows={2} />
        </Field>
        <Field label="Product link (optional)" hint="Where members shop with their code. Must start with https://">
          <input className={inputClass} value={form.link_url} onChange={set("link_url")} placeholder="https://" />
        </Field>
        {message && <p className="text-sm font-semibold text-foreground-secondary">{message}</p>}
        <div className="flex gap-2">
          <button disabled={busy} className="rounded-full bg-rival-red px-5 py-2.5 text-sm font-bold text-white disabled:opacity-60">
            {busy ? "Saving…" : editing ? "Save changes" : "Add product"}
          </button>
          {editing && (
            <button type="button" onClick={reset} className="rounded-full border border-border-subtle px-5 py-2.5 text-sm font-bold text-foreground">
              Cancel
            </button>
          )}
        </div>
      </form>

      <h3 className="mt-6 text-sm font-bold text-foreground">{user.isTrainer ? "All products" : "Your products"}</h3>
      {!items && <p className="mt-2 text-sm text-muted-2">Loading…</p>}
      {items?.length === 0 && <p className="mt-2 text-sm text-muted-2">None yet.</p>}
      <ul className="mt-2 space-y-2">
        {items?.map((p) => (
          <li key={p.id} className="flex items-center gap-3 rounded-xl border border-border-subtle bg-surface p-3">
            <Thumb url={p.image_url} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold text-foreground">{p.name}</p>
              <p className="truncate text-[11px] text-muted-2">
                {p.business_name} · {formatUsd(p.price_cents / 100)}
                {!p.active && " · hidden"}
              </p>
            </div>
            <RowActions item={p} onEdit={edit} onToggle={toggle} onDelete={remove} />
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---- Ads --------------------------------------------------------------------------------------

function AdsPanel({ user }) {
  const [items, setItems] = useState(null);
  const [form, setForm] = useState({ business_name: user.businessName || "", headline: "", discount_text: "", link_url: "" });
  const [image, setImage] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);

  const load = useCallback(() => fetchManagedAds(user).then(setItems).catch((e) => setMessage(errorText(e))), [user]);
  useEffect(() => {
    load();
  }, [load]);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setMessage(null);
    const link = optionalLink(form.link_url);
    if (!form.business_name.trim()) return setMessage("Add the business name.");
    if (link.error) return setMessage(link.error);
    if (!image && !form.headline.trim()) return setMessage("Add an image or a headline.");
    setBusy(true);
    try {
      const imageUrl = image ? await uploadShopImage(user.id, image.blob) : null;
      const saved = await saveAd({
        business_name: form.business_name.trim(),
        headline: form.headline.trim() || null,
        discount_text: form.discount_text.trim() || null,
        link_url: link.value,
        image_url: imageUrl,
      });
      setItems((list) => [saved, ...(list || [])]);
      setForm((f) => ({ ...f, headline: "", discount_text: "", link_url: "" }));
      setImage(null);
      setMessage("Ad is live on the home screen.");
    } catch (err) {
      setMessage(errorText(err));
    }
    setBusy(false);
  };

  const toggle = async (ad) => {
    try {
      const saved = await saveAd({ active: !ad.active }, ad.id);
      setItems((list) => list.map((x) => (x.id === saved.id ? saved : x)));
    } catch (err) {
      setMessage(errorText(err));
    }
  };
  const remove = async (ad) => {
    try {
      await deleteAd(ad);
      setItems((list) => list.filter((x) => x.id !== ad.id));
    } catch (err) {
      setMessage(errorText(err));
    }
  };

  return (
    <div>
      <form onSubmit={submit} className="space-y-4 rounded-2xl border border-border-subtle bg-surface p-4">
        <p className="text-sm font-extrabold text-foreground">New ad banner</p>
        <p className="text-[11px] text-muted-2">
          Shows at the top of the home screen with a &quot;Sponsored&quot; label. With several active ads, members see one at random.
          Without an image, the banner falls back to a text layout.
        </p>
        <div>
          <span className="text-xs font-bold text-foreground-secondary">Banner image</span>
          <div className="mt-1">
            <ImageCropper label="Banner image" outputWidth={1200} outputHeight={400} onCropped={(blob, preview) => setImage({ blob, preview })} />
          </div>
          {image && (
            <div className="relative mt-3 overflow-hidden rounded-xl" style={{ aspectRatio: "1200 / 400" }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={image.preview} alt="Banner preview" className="absolute inset-0 h-full w-full object-cover" />
              <span className="absolute left-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-bold uppercase text-white">Sponsored</span>
            </div>
          )}
        </div>
        <Field label="Business name">
          <input className={inputClass} value={form.business_name} onChange={set("business_name")} maxLength={80} />
        </Field>
        <Field label="Headline (optional)">
          <input className={inputClass} value={form.headline} onChange={set("headline")} maxLength={80} placeholder="Electrolytes built for race day" />
        </Field>
        <Field label="Discount text (optional)">
          <input className={inputClass} value={form.discount_text} onChange={set("discount_text")} maxLength={40} placeholder="20% off" />
        </Field>
        <Field label='"Shop now" link (optional)' hint="Must start with https://">
          <input className={inputClass} value={form.link_url} onChange={set("link_url")} placeholder="https://" />
        </Field>
        {message && <p className="text-sm font-semibold text-foreground-secondary">{message}</p>}
        <button disabled={busy} className="rounded-full bg-rival-red px-5 py-2.5 text-sm font-bold text-white disabled:opacity-60">
          {busy ? "Saving…" : "Publish ad"}
        </button>
      </form>

      <h3 className="mt-6 text-sm font-bold text-foreground">{user.isTrainer ? "All ads" : "Your ads"}</h3>
      {!items && <p className="mt-2 text-sm text-muted-2">Loading…</p>}
      {items?.length === 0 && <p className="mt-2 text-sm text-muted-2">None yet.</p>}
      <ul className="mt-2 space-y-2">
        {items?.map((ad) => (
          <li key={ad.id} className="flex items-center gap-3 rounded-xl border border-border-subtle bg-surface p-3">
            <Thumb url={ad.image_url} wide />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold text-foreground">{ad.headline || ad.business_name}</p>
              <p className="truncate text-[11px] text-muted-2">
                {ad.business_name}
                {ad.discount_text && ` · ${ad.discount_text}`}
                {!ad.active && " · hidden"}
              </p>
            </div>
            <RowActions item={ad} onToggle={toggle} onDelete={remove} />
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---- Codes ------------------------------------------------------------------------------------

function CodesPanel() {
  const [input, setInput] = useState("");
  const [code, setCode] = useState(null);
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState(false);

  const call = async (method) => {
    setBusy(true);
    setMessage(null);
    try {
      const res = await authFetch(`/api/shop/codes/${encodeURIComponent(input.trim())}`, { method });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMessage(data.error || "Something went wrong.");
        if (method === "GET") setCode(null);
      } else {
        setCode(data.code);
        if (method === "POST") setMessage("Marked as used.");
      }
    } catch {
      setMessage("Couldn't reach the server.");
    }
    setBusy(false);
  };

  const statusLabel = { active: "Valid", used: "Already used", refunded: "Expired (points refunded)" };

  return (
    <div className="rounded-2xl border border-border-subtle bg-surface p-4">
      <p className="text-sm font-extrabold text-foreground">Check a member&apos;s code</p>
      <p className="mt-1 text-[11px] text-muted-2">
        Look up a code at checkout, apply the discount, then mark it used so it can&apos;t be used again. You can only see codes for
        your own products.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (input.trim()) call("GET");
        }}
        className="mt-3 flex gap-2"
      >
        <input
          className={`${inputClass} font-mono uppercase`}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="RIVAL-XXXX-XXXX"
        />
        <button disabled={busy} className="shrink-0 rounded-full bg-rival-red px-4 text-sm font-bold text-white disabled:opacity-60">
          Look up
        </button>
      </form>
      {message && <p className="mt-2 text-sm font-semibold text-foreground-secondary">{message}</p>}
      {code && (
        <div className="mt-3 rounded-xl border border-border-subtle bg-background p-3 text-sm">
          <p className="font-mono font-bold text-foreground">{code.code}</p>
          <p className="mt-1 text-foreground-secondary">
            {code.percent}% off one order, up to {formatUsd(code.maxDiscount)} · {code.productName}
          </p>
          <p className="mt-1 text-xs text-muted-2">
            {statusLabel[code.status]} · expires {new Date(code.expiresAt).toLocaleDateString()}
          </p>
          {code.status === "active" && (
            <button
              onClick={() => call("POST")}
              disabled={busy}
              className="mt-3 rounded-full bg-emerald-500 px-4 py-2 text-xs font-bold text-black disabled:opacity-60"
            >
              Mark as used
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// Trainer accounts only: undo your own Shop testing (codes, program points, spendable balance).
function ResetMyTestDataPanel() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);

  const reset = async () => {
    if (
      !window.confirm(
        "Reset your own Shop test data? This deletes every code you've redeemed, takes back the program points you've earned, and sets your spendable points back to your lifetime total. Nobody else's account is touched."
      )
    )
      return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await authFetch("/api/shop/reset-mine", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      setMessage(
        res.ok
          ? `Done. Removed ${data.codesRemoved} code${data.codesRemoved === 1 ? "" : "s"} and ${data.programPointsRemoved} program point${
              data.programPointsRemoved === 1 ? "" : "s"
            }. Lifetime: ${data.lifetime}, spendable: ${data.spendable}.`
          : data.error || "Something went wrong."
      );
    } catch {
      setMessage("Couldn't reach the server.");
    }
    setBusy(false);
  };

  return (
    <div className="mt-8 rounded-2xl border border-dashed border-border-subtle p-4">
      <p className="text-sm font-extrabold text-foreground">Testing: reset my points and codes</p>
      <p className="mt-1 text-[11px] text-muted-2">
        Only trainer accounts see this. It resets your own account: your redeemed codes are deleted (so you can redeem again this
        month), your program points are taken back (so you can earn them again), and your spendable points go back to your lifetime
        total. Challenge points are not changed.
      </p>
      <button
        onClick={reset}
        disabled={busy}
        className="mt-3 rounded-full border border-rival-red px-4 py-2 text-xs font-bold text-rival-red disabled:opacity-60"
      >
        {busy ? "Resetting…" : "Reset my test data"}
      </button>
      {message && <p className="mt-2 text-sm font-semibold text-foreground-secondary">{message}</p>}
    </div>
  );
}

// /shop/manage: business accounts and trainers add Shop products and home-screen ad banners, and
// check members' discount codes. Works before the Shop launches, so businesses can stock it.
export default function ShopManageScreen() {
  const { user, initializing } = useAuth();
  const [segment, setSegment] = useState(SEGMENTS[0]);

  let body;
  if (initializing) body = <p className="pt-16 text-center text-sm text-muted-2">Loading…</p>;
  else if (!user || !canSellInShop(user)) {
    body = (
      <div className="pt-16 text-center">
        <p className="text-lg font-bold text-foreground">Business accounts only</p>
        <p className="mt-1 text-sm text-muted-2">Only business accounts can add products and ads.</p>
        <Link href="/shop" className="mt-4 inline-block text-sm font-bold text-rival-red">
          Back to the Shop
        </Link>
      </div>
    );
  } else {
    body = (
      <>
        <Link href="/shop" className="text-xs font-bold text-rival-red">
          ← Shop
        </Link>
        <h1 className="mt-2 text-xl font-extrabold text-foreground">Manage Shop</h1>
        <p className="mt-1 text-sm text-muted">Products, ad banners, and discount codes.</p>
        <div className="mt-4">
          <SegmentedControl options={SEGMENTS} selected={segment} onSelect={setSegment} />
        </div>
        <div className="mt-4">
          {segment === "Products" && <ProductsPanel user={user} />}
          {segment === "Ad banner" && <AdsPanel user={user} />}
          {segment === "Check a code" && <CodesPanel />}
        </div>
        {user.isTrainer && <ResetMyTestDataPanel />}
      </>
    );
  }

  return (
    <div className="flex min-h-screen flex-1 flex-col bg-background">
      <TopBar />
      <main className="mx-auto w-full max-w-md flex-1 px-4 pb-28 pt-5">{body}</main>
      <BottomNav />
    </div>
  );
}
