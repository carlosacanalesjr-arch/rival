"use client";

import AdminPreviewBadge from "@/app/components/AdminPreviewBadge";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import TopBar from "@/app/components/TopBar";
import BottomNav from "@/app/components/BottomNav";
import { useAuth } from "@/app/lib/AuthContext";
import { useChallenges } from "@/app/lib/ChallengesContext";
import { authFetch } from "@/app/lib/authFetch";
import { fetchActiveProducts } from "@/app/lib/shop/shopData";
import {
  CODE_EXPIRY_DAYS,
  DISCOUNT_TIERS,
  MAX_DISCOUNT_PER_ORDER,
  REDEMPTIONS_PER_MONTH,
  SHOP_CATEGORIES,
  SHOP_LAUNCHED,
  bestAffordableTier,
  canOpenCategory,
  canManageProducts,
  canOpenShopManage,
  canUseShop,
  discountFor,
  formatUsd,
  nextTier,
} from "@/app/lib/shop/shopConfig";

const formatDate = (iso) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

function Page({ children }) {
  return (
    <div className="flex min-h-screen flex-1 flex-col bg-background">
      <TopBar />
      <main className="mx-auto w-full max-w-md flex-1 pb-28">{children}</main>
      <BottomNav />
    </div>
  );
}

function CenteredMessage({ children }) {
  return <div className="flex flex-col items-center gap-3 px-6 pt-24 text-center">{children}</div>;
}

function ManageLink({ user }) {
  return (
    <Link
      href="/shop/manage"
      className="inline-flex items-center gap-1.5 rounded-full border border-border-subtle bg-surface px-3.5 py-1.5 text-xs font-bold text-foreground hover:border-border-strong"
    >
      {canManageProducts(user) ? "Manage products & ads" : "Manage ad banners"}
    </Link>
  );
}

function ComingSoon({ user }) {
  return (
    <CenteredMessage>
      <span className="rounded-full bg-rival-red/15 px-2.5 py-1 text-[11px] font-bold text-rival-red">Shop</span>
      <p className="text-lg font-bold text-foreground">The Shop is coming soon</p>
      <p className="max-w-xs text-sm text-muted-2">
        Soon you&apos;ll trade the points you earn from challenges and programs for discounts from our partners. Keep earning:
        your points will be waiting.
      </p>
      {canOpenShopManage(user) && (
        <div className="mt-2">
          <ManageLink user={user} />
        </div>
      )}
    </CenteredMessage>
  );
}

// Spendable balance and progress toward the next discount tier.
function PointsHeader({ state }) {
  const balance = state?.spendable ?? 0;
  const top = DISCOUNT_TIERS[DISCOUNT_TIERS.length - 1].points;
  const next = nextTier(balance);
  const best = bestAffordableTier(balance);

  return (
    <div className="mx-4 mt-4 rounded-2xl border border-border-subtle bg-surface p-4">
      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wide text-muted-2">Spendable points</p>
          <p className="text-3xl font-extrabold text-foreground">{state ? balance.toLocaleString() : "–"}</p>
        </div>
        {state && (
          <p className="text-right text-[11px] text-muted-2">
            Lifetime: <span className="font-bold text-foreground-secondary">{state.lifetime.toLocaleString()}</span>
            <br />
            Shopping never lowers it
          </p>
        )}
      </div>
      {state?.owed > 0 && (
        <p className="mt-2 text-[11px] text-muted-2">
          {state.owed} point{state.owed === 1 ? " was" : "s were"} taken back after being spent (for example, from a challenge you
          left). Your next {state.owed === 1 ? "point goes" : `${state.owed} points go`} toward that first.
        </p>
      )}

      <div className="relative mt-4 h-2 rounded-full bg-surface-raised">
        <div className="h-2 rounded-full bg-rival-red transition-all" style={{ width: `${Math.min(100, (balance / top) * 100)}%` }} />
        {DISCOUNT_TIERS.map((t) => (
          <span
            key={t.points}
            className={`absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface ${
              balance >= t.points ? "bg-rival-red" : "bg-muted-3"
            }`}
            style={{ left: `${(t.points / top) * 100}%` }}
          />
        ))}
      </div>
      <div className="relative mt-2 h-4">
        {DISCOUNT_TIERS.map((t) => (
          <span
            key={t.points}
            className="absolute -translate-x-1/2 whitespace-nowrap text-[10px] font-bold text-muted-2"
            style={{ left: `${Math.min(92, Math.max(8, (t.points / top) * 100))}%` }}
          >
            {t.percent}%
          </span>
        ))}
      </div>

      <p className="mt-2 text-sm font-semibold text-foreground">
        {next
          ? `${next.points - balance} more point${next.points - balance === 1 ? "" : "s"} for ${next.percent}% off`
          : `You can redeem ${best.percent}% off, our best discount`}
        {next && best && <span className="font-normal text-muted"> · {best.percent}% off ready now</span>}
      </p>
      {state && (
        <p className="mt-1 text-[11px] text-muted-2">
          {state.canRedeemThisMonth
            ? `${REDEMPTIONS_PER_MONTH} redemption per month. Points roll over and only expire after 12 months with no activity.`
            : "You've used this month's redemption. You can redeem again next month."}
        </p>
      )}
    </div>
  );
}

function CopyButton({ text }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        navigator.clipboard?.writeText(text).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        });
      }}
      className="shrink-0 rounded-full border border-border-subtle px-3 py-1 text-[11px] font-bold text-foreground hover:border-border-strong"
    >
      {copied ? "Copied" : "Copy"}
    </button>
  );
}

const STATUS = {
  active: { label: "Active", className: "bg-emerald-500/15 text-emerald-400" },
  used: { label: "Used", className: "bg-surface-raised text-muted" },
  refunded: { label: "Expired · points refunded", className: "bg-amber-500/15 text-amber-400" },
};

function CodeRow({ code }) {
  const status = STATUS[code.status] || STATUS.active;
  return (
    <li className="px-4 py-3">
      <div className="flex items-center justify-between gap-3">
        <p className="font-mono text-sm font-bold tracking-wide text-foreground">{code.code}</p>
        {code.status === "active" ? <CopyButton text={code.code} /> : null}
      </div>
      <p className="mt-0.5 text-xs text-muted">
        {code.percent}% off at {code.businessName} · {code.productName}
      </p>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${status.className}`}>{status.label}</span>
        <span className="text-[11px] text-muted-2">
          {code.status === "active" && `Expires ${formatDate(code.expiresAt)}`}
          {code.status === "used" && code.usedAt && `Used ${formatDate(code.usedAt)}`}
          {code.status === "refunded" && `${code.points} points returned`}
        </span>
      </div>
    </li>
  );
}

function ProductCard({ product, balance, onOpen }) {
  const tier = bestAffordableTier(balance) || DISCOUNT_TIERS[0];
  return (
    <button
      type="button"
      onClick={() => onOpen(product)}
      className="flex flex-col overflow-hidden rounded-2xl border border-border-subtle bg-surface text-left transition hover:border-border-strong"
    >
      <div className="relative aspect-square w-full bg-surface-raised">
        {product.image_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={product.image_url} alt={product.name} className="absolute inset-0 h-full w-full object-cover" />
        ) : (
          <span className="absolute inset-0 flex items-center justify-center text-2xl font-extrabold text-muted-3">
            {product.business_name.slice(0, 2).toUpperCase()}
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col p-3">
        <p className="truncate text-[11px] font-semibold text-muted-2">{product.business_name}</p>
        <p className="line-clamp-2 text-sm font-bold leading-snug text-foreground">{product.name}</p>
        <p className="mt-1 text-sm font-extrabold text-foreground">{formatUsd(product.price_cents / 100)}</p>
        <p className="mt-auto pt-2 text-[11px] font-bold text-rival-red">
          Save {tier.percent}% with {tier.points} points
        </p>
      </div>
    </button>
  );
}

function RedeemSheet({ product, state, onClose, onRedeemed }) {
  const balance = state?.spendable ?? 0;
  const [selected, setSelected] = useState(() => (bestAffordableTier(balance) || DISCOUNT_TIERS[0]).points);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [issued, setIssued] = useState(null);
  const blocked = state && !state.canRedeemThisMonth;

  const redeem = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await authFetch("/api/shop/redeem", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId: product.id, points: selected }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setError(data.error || "Something went wrong. Try again.");
      else {
        setIssued(data.code);
        onRedeemed();
      }
    } catch {
      setError("Couldn't reach the server. Check your connection and try again.");
    }
    setBusy(false);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Redeem points on ${product.name}`}
        onClick={(e) => e.stopPropagation()}
        className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-border-subtle bg-background p-5 sm:rounded-3xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold text-muted-2">{product.business_name}</p>
            <p className="text-lg font-extrabold leading-tight text-foreground">{product.name}</p>
            <p className="text-sm font-bold text-foreground-secondary">{formatUsd(product.price_cents / 100)}</p>
          </div>
          <button onClick={onClose} aria-label="Close" className="text-muted hover:text-foreground">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M18 6 6 18M6 6l12 12" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        {product.description && <p className="mt-2 text-sm text-muted">{product.description}</p>}

        {issued ? (
          <div className="mt-5 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-4 text-center">
            <p className="text-xs font-bold text-emerald-400">Your discount code</p>
            <p className="mt-1 font-mono text-2xl font-extrabold tracking-wider text-foreground">{issued.code}</p>
            <div className="mt-2 flex justify-center">
              <CopyButton text={issued.code} />
            </div>
            <p className="mt-3 text-xs text-muted">
              {issued.percent}% off one order at {issued.businessName} (up to {formatUsd(issued.maxDiscount)}). Expires{" "}
              {formatDate(issued.expiresAt)}. If you don&apos;t use it, your {issued.points} points come back.
            </p>
            {issued.linkUrl && (
              <a
                href={issued.linkUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-4 inline-block rounded-full bg-rival-red px-5 py-2.5 text-sm font-bold text-white hover:bg-red-600"
              >
                Shop now
              </a>
            )}
          </div>
        ) : (
          <>
            <p className="mt-5 text-xs font-bold uppercase tracking-wide text-muted-2">Choose a discount</p>
            <div className="mt-2 space-y-2">
              {DISCOUNT_TIERS.map((t) => {
                const affordable = balance >= t.points;
                return (
                  <label
                    key={t.points}
                    className={`flex items-center justify-between gap-3 rounded-xl border p-3 ${
                      selected === t.points ? "border-rival-red bg-rival-red/10" : "border-border-subtle bg-surface"
                    } ${affordable ? "cursor-pointer" : "opacity-50"}`}
                  >
                    <span className="flex items-center gap-3">
                      <input
                        type="radio"
                        name="tier"
                        disabled={!affordable}
                        checked={selected === t.points}
                        onChange={() => setSelected(t.points)}
                        className="accent-rival-red"
                      />
                      <span>
                        <span className="block text-sm font-bold text-foreground">{t.percent}% off</span>
                        <span className="block text-[11px] text-muted-2">
                          {t.points} points{!affordable && ` · ${t.points - balance} more needed`}
                        </span>
                      </span>
                    </span>
                    <span className="text-sm font-extrabold text-emerald-400">
                      −{formatUsd(discountFor(product.price_cents, t.percent))}
                    </span>
                  </label>
                );
              })}
            </div>
            <p className="mt-3 text-[11px] text-muted-2">
              One discount per order, no stacking. Max {formatUsd(MAX_DISCOUNT_PER_ORDER)} off. One redemption per month. The code
              expires in {CODE_EXPIRY_DAYS} days; unused codes give your points back.
            </p>
            {error && <p className="mt-2 text-sm font-semibold text-rival-red">{error}</p>}
            <button
              onClick={redeem}
              disabled={busy || blocked || balance < selected}
              className="mt-4 w-full rounded-full bg-rival-red py-3 text-sm font-extrabold text-white hover:bg-red-600 disabled:opacity-50"
            >
              {blocked
                ? "Already redeemed this month"
                : balance < DISCOUNT_TIERS[0].points
                  ? `Earn ${DISCOUNT_TIERS[0].points - balance} more points to redeem`
                  : busy
                    ? "Redeeming…"
                    : `Redeem ${selected} points`}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

// Category chips. Members can't open categories that haven't launched: those show a Coming Soon
// badge. Trainer/admin accounts can open every category.
function CategoryChips({ user, selected, onSelect }) {
  return (
    <div role="tablist" aria-label="Shop categories" className="mt-6 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
      {SHOP_CATEGORIES.map((c) => {
        const canOpen = canOpenCategory(user, c);
        const active = selected === c.id;
        return (
          <button
            key={c.id}
            type="button"
            role="tab"
            aria-selected={active}
            aria-disabled={!canOpen}
            disabled={!canOpen}
            onClick={() => onSelect(c.id)}
            className={`flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-bold transition ${
              active
                ? "border-rival-red bg-rival-red text-white"
                : canOpen
                  ? "border-border-subtle bg-surface text-foreground hover:border-border-strong"
                  : "cursor-not-allowed border-border-subtle bg-surface text-muted-2"
            }`}
          >
            {c.label}
            {!c.launched && (
              <span
                className={`rounded-full px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wide ${
                  active ? "bg-white/20 text-white" : "bg-amber-500/15 text-amber-400"
                }`}
              >
                Coming Soon
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

function ShopBody({ user }) {
  const { refresh: refreshChallenges } = useChallenges();
  const [state, setState] = useState(null);
  const [stateError, setStateError] = useState(null);
  const [products, setProducts] = useState(null);
  const [productsError, setProductsError] = useState(null);
  const [open, setOpen] = useState(null);
  const [category, setCategory] = useState(() => (SHOP_CATEGORIES.find((c) => canOpenCategory(user, c)) || SHOP_CATEGORIES[0]).id);
  const selectedCategory = SHOP_CATEGORIES.find((c) => c.id === category);
  const shown = canOpenCategory(user, category) ? products?.filter((p) => p.category === category) : [];

  const loadState = useCallback(async () => {
    try {
      const res = await authFetch("/api/shop/state");
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setState(data);
        setStateError(null);
      } else setStateError(data.error || "We couldn't load your points.");
    } catch {
      setStateError("Couldn't reach the server.");
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount
    loadState();
    fetchActiveProducts()
      .then(setProducts)
      .catch((err) => {
        console.error("Couldn't load products", err);
        setProductsError("We couldn't load products.");
      });
  }, [loadState]);

  const activeCodes = state?.codes?.filter((c) => c.status === "active") || [];
  const pastCodes = state?.codes?.filter((c) => c.status !== "active") || [];

  return (
    <>
      {!SHOP_LAUNCHED && (
        <div className="flex flex-wrap items-center gap-2 border-b border-sky-400/30 bg-sky-500/10 px-4 py-2 text-[11px] font-bold text-sky-300">
          <AdminPreviewBadge />
          <span>Members see &quot;Coming soon&quot; until SHOP_LAUNCHED is on. Redemptions here are real.</span>
        </div>
      )}
      <div className="flex items-center justify-between gap-3 px-4 pt-5">
        <h1 className="text-display text-foreground">Shop</h1>
        {canOpenShopManage(user) && <ManageLink user={user} />}
      </div>
      <p className="mt-1 px-4 text-body text-muted">Earn points. Unlock discounts on Kairos gear.</p>

      <PointsHeader state={state} />
      {stateError && <p className="mx-4 mt-2 text-sm text-rival-red">{stateError}</p>}

      {activeCodes.length > 0 && (
        <section className="mt-6">
          <h2 className="px-4 text-heading text-foreground">Your codes</h2>
          <ul className="mx-4 mt-3 divide-y divide-border-subtle overflow-hidden rounded-2xl border border-border-subtle bg-surface">
            {activeCodes.map((c) => (
              <CodeRow key={c.code} code={c} />
            ))}
          </ul>
        </section>
      )}

      <CategoryChips user={user} selected={category} onSelect={setCategory} />
      {selectedCategory && !selectedCategory.launched && (
        <p className="mx-4 mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-sky-400/30 bg-sky-500/10 px-3 py-2 text-[11px] font-bold text-sky-300">
          <AdminPreviewBadge />
          <span>Members see {selectedCategory.label} as Coming Soon until its launch switch is on.</span>
        </p>
      )}

      <section className="mt-4">
        <h2 className="px-4 text-heading text-foreground">{selectedCategory?.label || "Products"}</h2>
        {productsError && <p className="px-4 pt-3 text-sm text-rival-red">{productsError}</p>}
        {!products && !productsError && <p className="px-4 pt-3 text-sm text-muted-2">Loading…</p>}
        {shown?.length === 0 && (
          <p className="mx-4 mt-3 rounded-2xl border border-dashed border-border-subtle p-6 text-center text-sm text-muted-2">
            No products here yet. Check back soon.
          </p>
        )}
        {shown?.length > 0 && (
          <div className="mt-3 grid grid-cols-2 gap-3 px-4">
            {shown.map((p) => (
              <ProductCard key={p.id} product={p} balance={state?.spendable ?? 0} onOpen={setOpen} />
            ))}
          </div>
        )}
      </section>

      {pastCodes.length > 0 && (
        <section className="mt-8">
          <h2 className="px-4 text-heading text-foreground">Past codes</h2>
          <ul className="mx-4 mt-3 divide-y divide-border-subtle overflow-hidden rounded-2xl border border-border-subtle bg-surface">
            {pastCodes.map((c) => (
              <CodeRow key={c.code} code={c} />
            ))}
          </ul>
        </section>
      )}

      {open && (
        <RedeemSheet
          product={open}
          state={state}
          onClose={() => setOpen(null)}
          onRedeemed={() => {
            loadState();
            refreshChallenges();
          }}
        />
      )}
    </>
  );
}

// The Shop tab. Members see "Coming soon" until SHOP_LAUNCHED (app/lib/shop/shopConfig.js) is on;
// trainer/admin accounts always get the full Shop.
export default function ShopScreen() {
  const { user, initializing } = useAuth();

  let body;
  if (initializing) body = <CenteredMessage><p className="text-sm text-muted-2">Loading…</p></CenteredMessage>;
  else if (!user) {
    body = (
      <CenteredMessage>
        <p className="text-lg font-bold text-foreground">Sign in to use the Shop</p>
        <Link href="/login" className="rounded-full bg-rival-red px-5 py-2.5 text-sm font-bold text-white">
          Sign in
        </Link>
      </CenteredMessage>
    );
  } else if (!canUseShop(user)) body = <ComingSoon user={user} />;
  else body = <ShopBody user={user} />;

  return <Page>{body}</Page>;
}
