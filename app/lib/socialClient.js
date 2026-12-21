"use client";

import { authFetch } from "@/app/lib/authFetch";

// The app side of /api/social (app/lib/server/socialStore.js).
// Returns the JSON body, with `ok` false (and `error`) when the request failed.
export async function socialGet(params = {}) {
  const qs = new URLSearchParams(params).toString();
  try {
    const res = await authFetch(`/api/social${qs ? `?${qs}` : ""}`, { cache: "no-store" });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, ...data };
  } catch {
    return { ok: false, error: "Couldn't reach Kairos. Check your connection." };
  }
}

export async function socialPost(action, data = {}) {
  try {
    const res = await authFetch("/api/social", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, ...data }),
    });
    const body = await res.json().catch(() => ({}));
    return { ok: res.ok && body.available !== false, ...body };
  } catch {
    return { ok: false, error: "Couldn't reach Kairos. Check your connection." };
  }
}
