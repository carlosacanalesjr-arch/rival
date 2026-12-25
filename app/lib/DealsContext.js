"use client";

import { createContext, useContext, useEffect, useMemo, useSyncExternalStore } from "react";
import { authFetch } from "@/app/lib/authFetch";
import { useAuth } from "@/app/lib/AuthContext";

// Mirrors EventsContext.js exactly — same persist-to-localStorage pattern, same
// report/block shape, just for deals instead of events. Kept as a fully separate store (not
// a shared "listings" context) since the request asked for two distinct Contexts.
const DealsContext = createContext(null);
const STORAGE_KEY = "rival_deals_v1";
const HIDDEN_DEALS_KEY = "rival_deals_hidden_v1";

let cachedRaw;
// Sample deals this app used to start with. Devices that opened Explore back then still have
// them saved, so they're filtered out of what's stored (real posts have generated ids).
const DEMO_DEAL_IDS = new Set(["dl1", "dl2"]);
const NO_DEALS = [];
const withoutDemo = (list) => (Array.isArray(list) ? list.filter((item) => !DEMO_DEAL_IDS.has(item?.id)) : NO_DEALS);

let cachedDeals = NO_DEALS;
const listeners = new Set();

function readRaw() {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function getSnapshot() {
  const raw = readRaw();
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    try {
      cachedDeals = raw ? withoutDemo(JSON.parse(raw)) : NO_DEALS;
    } catch {
      cachedDeals = NO_DEALS;
    }
  }
  return cachedDeals;
}

function getServerSnapshot() {
  return NO_DEALS;
}

function subscribe(callback) {
  listeners.add(callback);
  window.addEventListener("storage", callback);
  return () => {
    listeners.delete(callback);
    window.removeEventListener("storage", callback);
  };
}

function writeDeals(nextDeals) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(nextDeals));
  } catch {
    // Storage full or unavailable — posts/reports just won't survive a reload.
  }
  cachedRaw = undefined;
  listeners.forEach((listener) => listener());
}

// "Not interested" is personal and silent (no notification to the business, not a report,
// not visible to admin) — so it's keyed per-email, same pattern as ContentGuidelinesModal's
// per-email ack map, rather than a single flat list like the old global block store was.
const EMPTY_HIDDEN = {};
let cachedHiddenRaw;
let cachedHiddenMap = EMPTY_HIDDEN;
const hiddenListeners = new Set();

function readHiddenRaw() {
  try {
    return localStorage.getItem(HIDDEN_DEALS_KEY);
  } catch {
    return null;
  }
}

function getHiddenSnapshot() {
  const raw = readHiddenRaw();
  if (raw !== cachedHiddenRaw) {
    cachedHiddenRaw = raw;
    try {
      cachedHiddenMap = raw ? JSON.parse(raw) : EMPTY_HIDDEN;
    } catch {
      cachedHiddenMap = EMPTY_HIDDEN;
    }
  }
  return cachedHiddenMap;
}

function getHiddenServerSnapshot() {
  return EMPTY_HIDDEN;
}

function subscribeHidden(callback) {
  hiddenListeners.add(callback);
  window.addEventListener("storage", callback);
  return () => {
    hiddenListeners.delete(callback);
    window.removeEventListener("storage", callback);
  };
}

function writeHiddenMap(next) {
  try {
    localStorage.setItem(HIDDEN_DEALS_KEY, JSON.stringify(next));
  } catch {
    // Storage full or unavailable — the hide just won't survive a reload.
  }
  cachedHiddenRaw = undefined;
  hiddenListeners.forEach((listener) => listener());
}

// Deals from Kairos partners (Advertiser), approved by the admin: shared by everyone
// (/api/deals, supabase/migrations/20270113000000_business_partners.sql). Deals saved on this
// device by the old form are kept and listed after them.
// Loaded the first time a screen that uses deals opens (useDeals), once per signed-in account.
let shared = { userId: null, deals: NO_DEALS };
let sharedLoading = null;
const sharedListeners = new Set();
const subscribeShared = (cb) => {
  sharedListeners.add(cb);
  return () => sharedListeners.delete(cb);
};
const getShared = () => shared;
const getSharedServer = () => shared;

function loadSharedDeals(userId) {
  if (!userId || shared.userId === userId || sharedLoading === userId) return;
  sharedLoading = userId;
  authFetch("/api/deals", { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null))
    .then((body) => {
      shared = { userId, deals: Array.isArray(body?.deals) ? body.deals : NO_DEALS };
      sharedListeners.forEach((l) => l());
    })
    .catch(() => {})
    .finally(() => {
      if (sharedLoading === userId) sharedLoading = null;
    });
}

export function DealsProvider({ children }) {
  const localDeals = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const { user } = useAuth();
  const userId = user?.id || null;
  const sharedState = useSyncExternalStore(subscribeShared, getShared, getSharedServer);
  const sharedDeals = sharedState.userId === userId ? sharedState.deals : NO_DEALS;
  const deals = useMemo(() => [...sharedDeals, ...localDeals], [sharedDeals, localDeals]);
  const hiddenMap = useSyncExternalStore(subscribeHidden, getHiddenSnapshot, getHiddenServerSnapshot);

  const addDeal = (data, postedByEmail) => {
    const deal = {
      id: `dl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      status: "approved",
      reports: [],
      createdAt: new Date().toISOString(),
      postedByEmail,
      ...data,
    };
    writeDeals([deal, ...localDeals]);
    return deal;
  };

  const reportDeal = (id, reason, note) => {
    writeDeals(
      localDeals.map((d) =>
        d.id === id
          ? {
              ...d,
              status: "reported",
              reports: [...(d.reports || []), { reason, note: note || null, reportedAt: new Date().toISOString() }],
            }
          : d
      )
    );
  };

  const hideDeal = (dealId, email) => {
    if (!email || !dealId) return;
    const current = hiddenMap[email] || [];
    if (current.includes(dealId)) return;
    writeHiddenMap({ ...hiddenMap, [email]: [...current, dealId] });
  };

  const value = {
    userId,
    // Whether the shared (partner) deals have loaded for this account.
    sharedLoaded: Boolean(userId) && sharedState.userId === userId,
    deals,
    addDeal,
    reportDeal,
    getDeal: (id) => deals.find((d) => d.id === id),
    hideDeal,
    isDealHidden: (dealId, email) => Boolean(email && (hiddenMap[email] || []).includes(dealId)),
  };

  return <DealsContext.Provider value={value}>{children}</DealsContext.Provider>;
}

export function useDeals() {
  const ctx = useContext(DealsContext);
  if (!ctx) {
    throw new Error("useDeals must be used within a DealsProvider");
  }
  const { userId } = ctx;
  useEffect(() => loadSharedDeals(userId), [userId]);
  return ctx;
}
