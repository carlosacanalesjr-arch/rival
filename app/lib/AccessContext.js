"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { useAuth } from "@/app/lib/AuthContext";
import { fetchMyAccess } from "@/app/lib/accessCodes";

// The signed-in member's access (app/lib/accessCodes.js): whether they're let into the app
// (invite-only), free membership until when, programs unlocked by a code, and saved discounts.
// While the migration hasn't been run, status is "unavailable" and everyone is let in as before.
const AccessContext = createContext(null);

const NONE = { status: "none", access: null };

export function AccessProvider({ children }) {
  const { user } = useAuth();
  const userId = user?.id || null;
  // { userId, status: "ok" | "unavailable" | "error", access }
  const [state, setState] = useState(null);
  const [reloads, setReloads] = useState(0);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    fetchMyAccess().then((r) => {
      if (!cancelled) setState({ userId, status: r.status, access: r.access || null });
    });
    return () => {
      cancelled = true;
    };
  }, [userId, reloads]);

  const refresh = useCallback(() => setReloads((n) => n + 1), []);
  const current = !userId ? NONE : state?.userId === userId ? state : { status: "loading", access: null };
  const programs = current.access?.programs || [];

  const value = {
    status: current.status,
    access: current.access,
    loaded: current.status !== "loading",
    // Unknown (migration not run, or couldn't load) counts as allowed, so nobody is locked out.
    hasAccess: current.status !== "ok" || current.access.hasAccess,
    // A program category ("Pilates", "HYROX", …) unlocked by a code, and until when.
    programCodeUntil: (category) => programs.find((p) => p.programId === category)?.expiresAt || null,
    hasProgramCode: (category) => programs.some((p) => p.programId === category),
    refresh,
  };
  return <AccessContext.Provider value={value}>{children}</AccessContext.Provider>;
}

export function useAccess() {
  const ctx = useContext(AccessContext);
  if (!ctx) throw new Error("useAccess must be used within an AccessProvider");
  return ctx;
}
