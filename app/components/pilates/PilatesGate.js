"use client";

import { useRouter } from "next/navigation";
import { useAccess } from "@/app/lib/AccessContext";
import { discountLine, pickDiscount } from "@/app/lib/payments/discounts";
import ComingSoonScreen from "@/app/components/ComingSoonScreen";
import { usePilatesAccess, PREVIEW_MODES } from "@/app/lib/pilates/PilatesAccessContext";
import { PILATES_CLASS_TYPES, PILATES_PRICING, formatPrice } from "@/app/lib/pilates/pilatesConfig";
import { PilatesHeader } from "@/app/components/pilates/PilatesShared";

function CenteredMessage({ children }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-background px-6 text-center">
      {children}
    </div>
  );
}

// Trainer-only bar: switch between full access and what a member sees at each trial stage.
// Nothing is saved to the trainer's account in any of these modes.
function TrainerPreviewBar() {
  const { previewMode, setPreviewMode } = usePilatesAccess();
  return (
    <div className="border-b border-amber-500/30 bg-amber-500/10 px-4 py-2">
      <div className="mx-auto flex w-full max-w-md flex-wrap items-center gap-x-3 gap-y-1.5">
        <span className="text-[11px] font-bold text-amber-400">Trainer preview · view as</span>
        <div className="flex flex-wrap gap-1">
          {PREVIEW_MODES.map((m) => (
            <button
              key={m.key}
              onClick={() => setPreviewMode(m.key)}
              className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                previewMode === m.key
                  ? "bg-amber-400 text-black"
                  : "border border-amber-500/40 text-amber-300 hover:bg-amber-500/15"
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

// Placeholder until payments are connected: the provider answers "Payments coming soon."
// (app/lib/pilates/payments/). Restore Purchases only shows where the store supports it (iPhone).
function SubscribeButton({ label = "Subscribe to continue", className = "" }) {
  const { subscribe, restorePurchases, canRestore, purchasing, purchaseMessage } = usePilatesAccess();
  return (
    <div className={className}>
      <button
        onClick={subscribe}
        disabled={purchasing}
        className="w-full rounded-full bg-rival-red py-3 text-sm font-extrabold tracking-wide text-white hover:bg-red-600 disabled:opacity-60"
      >
        {purchasing ? "One moment…" : label}
      </button>
      {canRestore && (
        <button
          onClick={restorePurchases}
          disabled={purchasing}
          className="mt-3 w-full text-xs font-semibold text-muted-2 hover:text-foreground-secondary disabled:opacity-60"
        >
          Restore Purchases
        </button>
      )}
      {purchaseMessage && (
        <p role="status" className="mt-2 text-center text-sm font-semibold text-foreground-secondary">
          {purchaseMessage}
        </p>
      )}
    </div>
  );
}

function PriceLine() {
  return (
    <p className="text-sm text-muted">
      <span className="text-2xl font-extrabold text-foreground">{formatPrice(PILATES_PRICING.addOnMonthly)}</span>
      <span className="text-muted-2">/month</span>
      <span className="mt-1 block text-xs text-muted-2">
        Add-on to your {formatPrice(PILATES_PRICING.basePlanMonthly)}/month membership
      </span>
    </p>
  );
}

function IncludedList() {
  return (
    <ul className="mt-4 grid grid-cols-2 gap-2 text-left">
      {PILATES_CLASS_TYPES.map((t) => (
        <li key={t.slug} className="rounded-xl border border-border-subtle bg-surface px-3 py-2 text-xs font-semibold text-foreground-secondary">
          {t.name}
        </li>
      ))}
    </ul>
  );
}

// Shown before a member has ever started a trial.
function TrialOffer() {
  const { startTrial, starting, startError, isPreview } = usePilatesAccess();
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <PilatesHeader title="Pilates" backHref="/programs" />
      <main className="mx-auto w-full max-w-md flex-1 px-4 pb-12 pt-6 text-center">
        <span className="inline-block rounded-full bg-rival-red/15 px-2.5 py-1 text-[11px] font-bold text-rival-red">
          Premium add-on
        </span>
        <h2 className="mt-3 text-2xl font-extrabold text-foreground">Pilates Studio</h2>
        <p className="mt-2 text-sm text-muted">
          Follow-along classes across every style. Try everything free for {PILATES_PRICING.trialDays} days.
        </p>
        <div className="mt-5">
          <PriceLine />
        </div>
        <IncludedList />
        <button
          onClick={startTrial}
          disabled={starting}
          className="mt-6 w-full rounded-full bg-rival-red py-3 text-sm font-extrabold tracking-wide text-white hover:bg-red-600 disabled:opacity-60"
        >
          {starting ? "Starting…" : `Start ${PILATES_PRICING.trialDays}-day free trial`}
        </button>
        {startError && <p className="mt-2 text-xs text-rival-red">{startError}</p>}
        <p className="mt-3 text-[11px] text-muted-2">
          One free trial per account. No payment details needed to start.
          {isPreview && " (Trainer preview: nothing is saved.)"}
        </p>
      </main>
    </div>
  );
}

// A discount code the member redeemed (Profile > Have a code?) that covers Pilates. It's applied
// at checkout once payments are connected (app/lib/payments/discounts.js).
function SavedDiscount() {
  const { access } = useAccess();
  const discount = pickDiscount(access?.discounts, "Pilates");
  if (!discount) return null;
  return (
    <p className="mt-4 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-400">
      Code {discount.code}: {discountLine(discount)}, applied at checkout.
    </p>
  );
}

// Shown once the free trial has ended and there's no active subscription.
function Paywall() {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <PilatesHeader title="Pilates" backHref="/programs" />
      <main className="mx-auto w-full max-w-md flex-1 px-4 pb-12 pt-6 text-center">
        <span className="inline-block rounded-full border border-border-subtle bg-surface-raised px-2.5 py-1 text-[11px] font-bold text-foreground-secondary">
          Free trial ended
        </span>
        <h2 className="mt-3 text-2xl font-extrabold text-foreground">Subscribe to continue</h2>
        <p className="mt-2 text-sm text-muted">
          Your {PILATES_PRICING.trialDays}-day free trial is over. Subscribe to keep taking every Pilates class.
        </p>
        <div className="mt-5">
          <PriceLine />
        </div>
        <IncludedList />
        <SavedDiscount />
        <SubscribeButton className="mt-6" />
      </main>
    </div>
  );
}

function TrialBanner({ daysLeft }) {
  const text =
    daysLeft == null ? "Free trial" : daysLeft <= 1 ? "Free trial · last day" : `Free trial · ${daysLeft} days left`;
  return (
    <div className="border-b border-rival-red/30 bg-rival-red/10 px-4 py-2">
      <div className="mx-auto flex w-full max-w-md items-center justify-between gap-3">
        <span className="text-xs font-bold text-rival-red">{text}</span>
        <span className="text-[11px] text-muted-2">
          Then {formatPrice(PILATES_PRICING.addOnMonthly)}/month
        </span>
      </div>
    </div>
  );
}

// Unlocked with a program access code (Admin > Codes).
function CodeBanner({ daysLeft }) {
  const text = daysLeft == null ? "Unlocked with a code" : daysLeft <= 1 ? "Unlocked with a code · last day" : `Unlocked with a code · ${daysLeft} days left`;
  return (
    <div className="border-b border-emerald-500/30 bg-emerald-500/10 px-4 py-2">
      <p className="mx-auto w-full max-w-md text-xs font-bold text-emerald-400">{text}</p>
    </div>
  );
}

// Wraps every page under /programs/pilates. In order:
//   - Pilates still in comingSoonCategories and not a trainer -> Coming Soon screen
//   - signed out -> sign-in prompt
//   - never trialed -> trial offer; trial over and not subscribed -> paywall
//   - otherwise the page itself (with a trial banner during the trial)
export default function PilatesGate({ children }) {
  const router = useRouter();
  const { authLoading, locked, loading, error, signedIn, isTrainer, access, reload, contentReady, contentError, retryContent } =
    usePilatesAccess();
  const loadingScreen = (
    <CenteredMessage>
      <p className="text-sm text-muted-2">Loading…</p>
    </CenteredMessage>
  );

  if (authLoading) return loadingScreen;

  if (locked) {
    return <ComingSoonScreen title="Pilates" category="Pilates" />;
  }

  if (!signedIn) {
    return (
      <CenteredMessage>
        <p className="text-lg font-bold text-foreground">Sign in to take Pilates classes</p>
        <button onClick={() => router.push("/login")} className="rounded-full bg-rival-red px-5 py-2.5 text-sm font-bold text-white">
          Sign in
        </button>
      </CenteredMessage>
    );
  }

  if (loading) return loadingScreen;

  // The database's own launch switch is still off (supabase/migrations/20261211000000_pilates_launch_gate.sql),
  // even though the app's PILATES_LAUNCHED is on.
  if (access?.status === "not_launched") {
    return <ComingSoonScreen title="Pilates" category="Pilates" />;
  }

  if (error) {
    return (
      <CenteredMessage>
        <p className="text-lg font-bold text-foreground">{error}</p>
        <button onClick={reload} className="rounded-full bg-rival-red px-5 py-2.5 text-sm font-bold text-white">
          Try again
        </button>
      </CenteredMessage>
    );
  }

  let body;
  if (access.hasAccess && contentError) {
    body = (
      <CenteredMessage>
        <p className="text-lg font-bold text-foreground">{contentError}</p>
        <button onClick={retryContent} className="rounded-full bg-rival-red px-5 py-2.5 text-sm font-bold text-white">
          Try again
        </button>
      </CenteredMessage>
    );
  } else if (access.hasAccess && !contentReady) {
    body = loadingScreen;
  } else if (access.hasAccess) {
    body = (
      <>
        {access.status === "trial" && <TrialBanner daysLeft={access.daysLeft} />}
        {access.status === "code" && <CodeBanner daysLeft={access.daysLeft} />}
        {children}
      </>
    );
  } else if (access.status === "trial_expired") {
    body = <Paywall />;
  } else {
    body = <TrialOffer />;
  }

  return (
    <>
      {isTrainer && <TrainerPreviewBar />}
      {body}
    </>
  );
}
