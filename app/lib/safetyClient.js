"use client";

// Safety Prep from the app (server: app/lib/server/safetyPrepStore.js, /api/safety-prep).
import { useCallback, useEffect, useState } from "react";
import { authFetch } from "@/app/lib/authFetch";

async function call(url, options) {
  try {
    const res = await authFetch(url, options);
    const body = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, ...body };
  } catch {
    return { ok: false, error: "Couldn't reach Kairos. Check your connection." };
  }
}

export const fetchSafetyPrep = () => call("/api/safety-prep", { cache: "no-store" });
export const safetyAction = (body) =>
  call("/api/safety-prep", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

// { config, me, error, loading, act(body) -> result }. `act` updates `me` from the reply.
export function useSafetyPrep(enabled = true) {
  const [state, setState] = useState({ config: null, me: null, error: null, loading: enabled });
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    fetchSafetyPrep().then((r) => {
      if (!live) return;
      setState(r.ok ? { config: r.config, me: r.me, error: null, loading: false } : { config: null, me: null, error: r.error || "Couldn't load Safety Prep.", loading: false });
    });
    return () => {
      live = false;
    };
  }, [enabled]);
  const act = useCallback(async (body) => {
    const r = await safetyAction(body);
    if (r.ok && r.me) setState((s) => ({ ...s, me: r.me }));
    return r;
  }, []);
  return { ...state, act };
}
