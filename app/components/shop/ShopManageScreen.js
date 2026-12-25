"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import TopBar from "@/app/components/TopBar";
import BottomNav from "@/app/components/BottomNav";
import SegmentedControl from "@/app/components/explore/SegmentedControl";
import ImageCropper from "@/app/components/shop/ImageCropper";
import PhotoCropEditor from "@/app/components/PhotoCropEditor";
import { readCrop } from "@/app/lib/imageCrop";
import { IMAGE_ACCEPT, checkImageFile, reportUploadError } from "@/app/lib/imageUpload";
import { useAuth } from "@/app/lib/AuthContext";
import { authFetch } from "@/app/lib/authFetch";
import {
  deleteAd,
  deleteProduct,
  fetchManagedAds,
  fetchManagedProducts,
  removeReplacedImages,
  saveAd,
  saveProduct,
  uploadCroppedShopImage,
} from "@/app/lib/shop/shopData";
import {
  DEFAULT_CATEGORY_ID,
  SHOP_CATEGORIES,
  canManageAds,
  canManageProducts,
  canOpenShopManage,
  formatUsd,
  getCategory,
} from "@/app/lib/shop/shopConfig";

// Trainer/admin accounts manage products (and check members' codes for them) and ads. Business
// accounts only upload ad banners: they can't add products to the Shop.
function segmentsFor(user) {
  return [
    ...(canManageProducts(user) ? ["Products"] : []),
    ...(canManageAds(user) ? ["Ad banner"] : []),
    ...(canManageProducts(user) ? ["Check a code"] : []),
  ];
}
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

// ---- Image crops ------------------------------------------------------------------------------

// What "Adjust crop" reopens for a saved row: its kept original and crop, or else the image itself.
function savedImageSource(row) {
  if (row?.image_original_url) return { source: row.image_original_url, crop: readCrop(row.image_crop) };
  if (row?.image_url) return { source: row.image_url, crop: null };
  return null;
}

const previewLabel = "text-[10px] font-semibold uppercase tracking-wide text-white/60";

// How a product will look as a Shop card, while cropping.
function ProductPreview({ cropBox, name, price }) {
  const cents = Math.round(Number(price) * 100);
  return (
    <div className="flex items-end gap-4">
      <div className="w-32 shrink-0 overflow-hidden rounded-xl bg-white/5">
        {cropBox("w-full")}
        <div className="px-2 py-1.5">
          <p className="truncate text-xs font-bold">{name || "Product name"}</p>
          <p className="text-[11px] text-white/70">{Number.isFinite(cents) && cents > 0 ? formatUsd(cents / 100) : "$24.99"}</p>
        </div>
      </div>
      <div className="flex flex-col items-center gap-1">
        {cropBox("h-12 w-12 rounded-lg")}
        <span className={previewLabel}>List</span>
      </div>
    </div>
  );
}

// How an ad will look as the home screen banner, while cropping.
function AdPreview({ cropBox }) {
  return (
    <div className="mx-auto max-w-sm">
      <div className="relative overflow-hidden rounded-xl">
        {cropBox("w-full")}
        <span className="absolute left-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-bold uppercase text-white">Sponsored</span>
      </div>
      <span className={`mt-1 block text-center ${previewLabel}`}>Home screen banner</span>
    </div>
  );
}

// "Crop" on a saved ad: re-crops its kept original (or picks a new image) without re-filling the form.
function AdImageButton({ ad, user, onSaved }) {
  const inputRef = useRef(null);
  const [editing, setEditing] = useState(null); // { id, source, crop }
  const [error, setError] = useState(null);

  const open = () => {
    const saved = savedImageSource(ad);
    if (saved) setEditing({ id: Date.now(), ...saved });
    else inputRef.current?.click();
  };
  const pickFile = (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      checkImageFile(file);
    } catch (err) {
      reportUploadError(err.message);
      return setError(err.message);
    }
    setError(null);
    setEditing({ id: Date.now(), source: file, crop: null });
  };
  const save = async (result) => {
    const fields = await uploadCroppedShopImage(user.id, result, ad);
    const saved = await saveAd(fields, ad.id);
    removeReplacedImages(ad, saved);
    onSaved(saved);
    setEditing(null);
  };

  return (
    <>
      <button
        type="button"
        onClick={open}
        title={error || undefined}
        className="rounded-full border border-border-subtle px-2.5 py-1 text-[11px] font-bold text-foreground"
      >
        {ad.image_url ? "Crop" : "Add image"}
      </button>
      <input ref={inputRef} type="file" accept={IMAGE_ACCEPT} className="sr-only" tabIndex={-1} onChange={pickFile} aria-label="Banner image" />
      {editing && (
        <PhotoCropEditor
          key={editing.id}
          title="Banner image"
          source={editing.source}
          initialCrop={editing.crop}
          aspect={3}
          shape="rounded"
          outputWidth={1200}
          previews={({ cropBox }) => <AdPreview cropBox={cropBox} />}
          onChooseNew={() => inputRef.current?.click()}
          onCancel={() => setEditing(null)}
          onSave={save}
        />
      )}
    </>
  );
}

// What "Adjust crop" reopens in a form: the image picked but not yet saved (its original, or the
// saved original it was re-cropped from), else the saved row's image.
function adjustSource(pending, row) {
  if (!pending) return savedImageSource(row);
  if (pending.original) return { source: pending.original, crop: pending.crop };
  const saved = savedImageSource(row);
  return saved && { source: saved.source, crop: pending.crop };
}

// ---- Products ---------------------------------------------------------------------------------

const emptyProduct = (user) => ({
  business_name: user.businessName || "",
  name: "",
  price: "",
  description: "",
  link_url: "",
  category: DEFAULT_CATEGORY_ID,
});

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
      category: p.category,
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
    if (!getCategory(form.category)) return setMessage("Pick a category.");
    if (!editing && !image) return setMessage("Add a product image.");

    setBusy(true);
    try {
      const imageFields = image ? await uploadCroppedShopImage(user.id, image, editing) : {};
      const saved = await saveProduct(
        {
          business_name: form.business_name.trim(),
          name: form.name.trim(),
          price_cents: price,
          description: form.description.trim() || null,
          link_url: link.value,
          ...imageFields,
          category: form.category,
        },
        editing?.id
      );
      if (image) removeReplacedImages(editing, saved);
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
              <ImageCropper
                label="Product image"
                outputWidth={800}
                outputHeight={800}
                shape="rounded"
                adjust={adjustSource(image, editing)}
                previews={({ cropBox }) => <ProductPreview cropBox={cropBox} name={form.name} price={form.price} />}
                onCropped={(blob, preview, extra) => setImage((prev) => ({ blob, preview, ...extra, original: extra.original || prev?.original }))}
              />
            </div>
          </div>
        </div>
        <Field
          label="Category"
          hint={
            getCategory(form.category)?.launched === false
              ? "This category is Coming Soon: members won't see the product until it launches."
              : "Where the product shows up in the Shop."
          }
        >
          <select className={inputClass} value={form.category} onChange={set("category")}>
            {!getCategory(form.category) && <option value={form.category}>Pick a category</option>}
            {SHOP_CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
                {c.launched ? "" : " (Coming Soon)"}
              </option>
            ))}
          </select>
        </Field>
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
                {p.business_name} · {formatUsd(p.price_cents / 100)} · {getCategory(p.category)?.label || "No category"}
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
      const imageFields = image ? await uploadCroppedShopImage(user.id, image) : { image_url: null };
      const saved = await saveAd({
        business_name: form.business_name.trim(),
        headline: form.headline.trim() || null,
        discount_text: form.discount_text.trim() || null,
        link_url: link.value,
        ...imageFields,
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
            <ImageCropper
              label="Banner image"
              outputWidth={1200}
              outputHeight={400}
              shape="rounded"
              adjust={adjustSource(image, null)}
              previews={({ cropBox }) => <AdPreview cropBox={cropBox} />}
              onCropped={(blob, preview, extra) => setImage((prev) => ({ blob, preview, ...extra, original: extra.original || prev?.original }))}
            />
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
            <div className="flex shrink-0 items-center gap-1.5">
              <AdImageButton ad={ad} user={user} onSaved={(saved) => setItems((list) => list.map((x) => (x.id === saved.id ? saved : x)))} />
              <RowActions item={ad} onToggle={toggle} onDelete={remove} />
            </div>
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

// /shop/manage: trainer/admin accounts add Shop products, check members' discount codes and add
// ad banners. Business accounts add ad banners only.
export default function ShopManageScreen() {
  const { user, initializing } = useAuth();
  const [picked, setPicked] = useState(null);
  const segments = user ? segmentsFor(user) : [];
  const segment = segments.includes(picked) ? picked : segments[0];

  let body;
  if (initializing) body = <p className="pt-16 text-center text-sm text-muted-2">Loading…</p>;
  else if (!user || !canOpenShopManage(user)) {
    body = (
      <div className="pt-16 text-center">
        <p className="text-lg font-bold text-foreground">Business accounts only</p>
        <p className="mt-1 text-sm text-muted-2">Only business accounts can add ad banners.</p>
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
        <h1 className="mt-2 text-xl font-extrabold text-foreground">
          {canManageProducts(user) ? "Manage Shop" : "Ad banners"}
        </h1>
        <p className="mt-1 text-sm text-muted">
          {canManageProducts(user)
            ? "Products, ad banners, and discount codes."
            : "Promote your business on the home screen. To post a deal, use Explore."}
        </p>
        {segments.length > 1 && (
          <div className="mt-4">
            <SegmentedControl options={segments} selected={segment} onSelect={setPicked} />
          </div>
        )}
        <div className="mt-4">
          {segment === "Products" && <ProductsPanel user={user} />}
          {segment === "Ad banner" && <AdsPanel user={user} />}
          {segment === "Check a code" && <CodesPanel />}
        </div>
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
