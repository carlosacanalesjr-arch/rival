"use client";

// The Kairos Ready Test (/api/kairos-ready) and HYROX sims (/api/hyrox-sims), from the app.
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

// { data (the GET reply), error, loading, act(body) -> result }. `act` updates data.me from the reply.
export function usePersonalTest(url) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  useEffect(() => {
    let live = true;
    call(url, { cache: "no-store" }).then((r) => {
      if (!live) return;
      setState(r.ok ? { data: r, error: null, loading: false } : { data: null, error: r.error || "Couldn't load.", loading: false });
    });
    return () => {
      live = false;
    };
  }, [url]);
  const act = useCallback(
    async (body) => {
      const r = await call(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (r.ok && r.me) setState((s) => ({ ...s, data: { ...s.data, me: r.me } }));
      return r;
    },
    [url]
  );
  return { ...state, act };
}
