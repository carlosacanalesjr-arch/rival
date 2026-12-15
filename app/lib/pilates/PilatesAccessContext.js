"use client";

import { createContext, useCallback, useContext, useEffect, useState, useSyncExternalStore } from "react";
import { supabase } from "@/app/lib/supabase";
import { useAuth } from "@/app/lib/AuthContext";
import { isLockedFor } from "@/app/lib/programsData";
import { useAccess } from "@/app/lib/AccessContext";
import { getPaymentProvider } from "@/app/lib/pilates/payments";
import { usePilatesContent } from "@/app/lib/pilates/pilatesStore";

// Who can see Pilates classes right now: the free trial, or a paid entitlement from any store
// (Stripe on web, RevenueCat for Apple in-app purchases). Which store doesn't matter here; the
// database merges them (get_pilates_access). Purchases go through app/lib/pilates/payments/.
// Read once when the Pilates section opens
// (app/programs/pilates/layout.js) from get_pilates_access() in Supabase, which works out trial
// and subscription state with the database's clock (supabase/migrations/20261208000000_pilates_addon.sql).
//
// Trainers always have full access. They can also preview what a member sees (no trial yet,
// mid-trial, trial over) without touching their own row: see PREVIEW_MODES.

const PilatesAccessContext = createContext(null);

// ---- Trainer preview mode, kept in sessionStorage so it survives moving between Pilates pages.
export const PREVIEW_MODES = [
  { key: "trainer", label: "Trainer" },
  { key: "none", label: "No trial" },
  { key: "trial", label: "In trial" },
  { key: "expired", label: "Trial over" },
];
const PREVIEW_KEY = "rival_pilates_preview_v1";
const previewListeners = new Set();

function readPreview() {
  try {
    const v = sessionStorage.getItem(PREVIEW_KEY);
    return PREVIEW_MODES.some((m) => m.key === v) ? v : "trainer";
  } catch {
    return "trainer";
  }
}
function subscribePreview(cb) {
  previewListeners.add(cb);
  return () => previewListeners.delete(cb);
}
function writePreview(mode) {
  try {
    sessionStorage.setItem(PREVIEW_KEY, mode);
  } catch {
    // Unavailable storage: the mode just resets on the next page.
  }
  previewListeners.forEach((cb) => cb());
}

// Whole days left, rounded up, from two server timestamps (so the device clock doesn't matter).
function daysBetween(fromIso, toIso) {
  if (!fromIso || !toIso) return null;
  const ms = new Date(toIso).getTime() - new Date(fromIso).getTime();
  return Math.max(0, Math.ceil(ms / 86400000));
}

function fromServer(data) {
  return {
    status: data?.status || "none",
    hasAccess: Boolean(data?.has_access),
    trialEndsAt: data?.trial_ends_at || null,
    daysLeft:
      data?.status === "trial"
        ? daysBetween(data.server_now, data.trial_ends_at)
        : data?.status === "code"
          ? daysBetween(data.server_now, data.code_ends_at)
          : null,
    // "stripe" | "revenuecat" | null: which store a paid subscription came from.
    paidVia: data?.paid_via || null,
  };
}

const PREVIEW_ACCESS = {
  trainer: { status: "trainer", hasAccess: true, trialEndsAt: null, daysLeft: null, paidVia: null },
  none: { status: "none", hasAccess: false, trialEndsAt: null, daysLeft: null, paidVia: null },
  trial: { status: "trial", hasAccess: true, trialEndsAt: null, daysLeft: 4, paidVia: null },
  expired: { status: "trial_expired", hasAccess: false, trialEndsAt: null, daysLeft: null, paidVia: null },
};

export function PilatesAccessProvider({ children }) {
  const { user, initializing } = useAuth();
  const isTrainer = Boolean(user?.isTrainer);
  const userId = user?.id || null;
  // While Pilates is still Coming Soon, members never get past the Coming Soon screen, so there's
  // nothing to look up.
  // A Pilates program access code (Admin > Codes) opens it before launch, too.
  const { loaded: accessLoaded, hasProgramCode } = useAccess();
  const locked = isLockedFor("Pilates", isTrainer) && !hasProgramCode("Pilates");

  const previewMode = useSyncExternalStore(subscribePreview, readPreview, () => "trainer");

  // { userId, access } or { userId, error } once loaded for the signed-in user.
  const [remote, setRemote] = useState(null);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState(null);
  const [reloadCount, setReloadCount] = useState(0);

  useEffect(() => {
    if (!userId || isTrainer || locked) return;
    let cancelled = false;
    supabase.rpc("get_pilates_access").then(({ data, error }) => {
      if (cancelled) return;
      if (error) {
        console.error("Couldn't load Pilates access", error);
        setRemote({ userId, error: "We couldn't check your Pilates access." });
      } else {
        setRemote({ userId, access: fromServer(data) });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [userId, isTrainer, locked, reloadCount]);

  const reload = useCallback(() => setReloadCount((n) => n + 1), []);

  const startTrial = useCallback(async () => {
    setStartError(null);
    if (isTrainer) {
      // Preview only: nothing is written for the trainer's own account.
      writePreview("trial");
      return;
    }
    setStarting(true);
    const { data, error } = await supabase.rpc("start_pilates_trial");
    setStarting(false);
    if (error) {
      console.error("Couldn't start Pilates trial", error);
      setStartError("We couldn't start your trial. Please try again.");
      return;
    }
    setRemote({ userId, access: fromServer(data) });
  }, [isTrainer, userId]);

  // Subscribe / Restore Purchases through the store for this platform. On success the access is
  // re-read from Supabase, which the store's webhook will have updated. (A webhook can land a few
  // seconds after the purchase; if that turns out to matter, have the provider call a server sync
  // route before returning ok.) Trainers get the same result as members but nothing is bought.
  const [purchasing, setPurchasing] = useState(false);
  const [purchaseMessage, setPurchaseMessage] = useState(null);
  const runPurchase = useCallback(
    async (action) => {
      setPurchaseMessage(null);
      setPurchasing(true);
      const result = await action();
      setPurchasing(false);
      if (result.ok) reload();
      else setPurchaseMessage(result.message);
    },
    [reload]
  );
  const subscribe = useCallback(() => runPurchase(() => getPaymentProvider().purchase()), [runPurchase]);
  const restorePurchases = useCallback(() => runPurchase(() => getPaymentProvider().restore()), [runPurchase]);

  let loading = false;
  let error = null;
  let access = null;
  if (initializing) loading = true;
  else if (!userId || locked) access = null;
  else if (isTrainer) access = PREVIEW_ACCESS[previewMode];
  else if (remote?.userId !== userId) loading = true;
  else if (remote.error) error = remote.error;
  else access = remote.access;

  // Class content comes from Supabase, readable only with access, so load it once access is known.
  const content = usePilatesContent(Boolean(access?.hasAccess));

  const value = {
    authLoading: initializing || (Boolean(userId) && !accessLoaded),
    locked,
    loading,
    error,
    signedIn: Boolean(userId),
    isTrainer,
    access,
    previewMode,
    isPreview: isTrainer && previewMode !== "trainer",
    setPreviewMode: writePreview,
    startTrial,
    starting,
    startError,
    reload,
    subscribe,
    restorePurchases,
    canRestore: getPaymentProvider().canRestore,
    purchasing,
    purchaseMessage,
    contentReady: content.ready,
    contentError: content.error,
    retryContent: content.retry,
  };

  return <PilatesAccessContext.Provider value={value}>{children}</PilatesAccessContext.Provider>;
}

export function usePilatesAccess() {
  const ctx = useContext(PilatesAccessContext);
  if (!ctx) throw new Error("usePilatesAccess must be used within a PilatesAccessProvider");
  return ctx;
}
