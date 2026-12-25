"use client";

import { useCallback, useEffect, useState } from "react";
import { authFetch } from "@/app/lib/authFetch";

// Calls a partner API route. Returns the JSON body plus { ok, status }.
export async function bizCall(path, { method = "GET", body } = {}) {
  try {
    const res = await authFetch(path, {
      method,
      cache: "no-store",
      ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
    });
    const json = await res.json().catch(() => ({}));
    return { ...json, ok: res.ok, status: res.status };
  } catch {
    return { ok: false, status: 0, error: "Couldn't reach Kairos. Check your connection." };
  }
}

// The signed-in account's partner status (/api/business): { loading, data, error, reload }.
// data: { available, application, profile, features, agreement, plans }.
export function usePartner() {
  const [state, setState] = useState({ loading: true, data: null, error: null });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    bizCall("/api/business").then((r) => {
      if (live) setState({ loading: false, data: r.ok ? r : null, error: r.ok ? null : r.error || "Couldn't load." });
    });
    return () => {
      live = false;
    };
  }, [tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { ...state, reload };
}

export const formatDay = (day) =>
  day ? new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : "";

// "Iron Gym" -> "IG" (a logo placeholder).
export const initials = (name) =>
  String(name || "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase() || "?";
