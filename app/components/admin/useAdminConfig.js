"use client";

import { useEffect, useState } from "react";
import { authFetch } from "@/app/lib/authFetch";

// A whole-setup admin page (Kairos Ready, HYROX Sims): loads templates.tests[key] from
// /api/admin/challenges and saves it with the "test-settings" action.
// Returns { draft, setDraft, changed, loadError, busy, message, save }.
export function useAdminConfig(key, clean) {
  const [draft, setDraft] = useState(null);
  const [saved, setSaved] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);

  useEffect(() => {
    let live = true;
    authFetch("/api/admin/challenges", { cache: "no-store" })
      .then((r) => r.json().then((body) => ({ ok: r.ok, body })))
      .then(({ ok, body }) => {
        if (!live) return;
        if (!ok) return setLoadError(body?.error || "Couldn't load.");
        const cfg = clean(body?.templates?.tests?.[key] || {});
        setDraft(cfg);
        setSaved(JSON.stringify(cfg));
      })
      .catch(() => live && setLoadError("Couldn't reach Kairos."));
    return () => {
      live = false;
    };
  }, [key, clean]);

  const changed = draft != null && JSON.stringify(clean(draft)) !== saved;

  async function save() {
    setBusy(true);
    setMessage(null);
    try {
      const res = await authFetch("/api/admin/challenges", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "test-settings", key, patch: { config: clean(draft) } }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) setMessage({ error: body.error || "Couldn't save." });
      else {
        const next = clean(body.data || draft);
        setDraft(next);
        setSaved(JSON.stringify(next));
        setMessage({ ok: "Saved. Members see it on their next load." });
      }
    } catch {
      setMessage({ error: "Couldn't reach Kairos." });
    }
    setBusy(false);
  }

  const update = (patch) => {
    setDraft((d) => ({ ...d, ...patch }));
    setMessage(null);
  };
  return { draft, update, changed, loadError, busy, message, save };
}

export function SaveBar({ busy, changed, message, onSave, testId }) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border-subtle bg-background/95 px-4 py-3 backdrop-blur">
      <div className="mx-auto flex max-w-md items-center gap-3">
        <p className={`flex-1 text-xs ${message?.error ? "text-rival-red" : message?.ok ? "text-emerald-400" : "text-muted-2"}`} data-testid={`${testId}-message`}>
          {message?.error || message?.ok || (changed ? "Unsaved changes" : "All saved")}
        </p>
        <button type="button" onClick={onSave} disabled={busy || !changed} className="btn btn-primary px-5" data-testid={`${testId}-save`}>
          {busy ? "Saving…" : "Save"}
        </button>
      </div>
    </div>
  );
}
