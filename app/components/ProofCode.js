"use client";

import { useEffect, useState } from "react";
import { authFetch } from "@/app/lib/authFetch";
import { PROOF_CODE_MINUTES, PROOF_KINDS } from "@/app/lib/challengeProof";
import { fileHash, imageDHash } from "@/app/lib/mediaFingerprint";

// Shared pieces of the anti-cheating checks (app/lib/challengeProof.js) for every submit/log form:
// the one-time code (asked for when the form opens), the Display photo / App screenshot picker and
// the photo fingerprints the duplicate check uses.

function useCountdown(expiresAt) {
  const [left, setLeft] = useState(null);
  useEffect(() => {
    if (!expiresAt) return undefined;
    const tick = () => setLeft(Math.max(0, Math.round((expiresAt - Date.now()) / 1000)));
    const id = setInterval(tick, 1000);
    const first = setTimeout(tick, 0);
    return () => {
      clearInterval(id);
      clearTimeout(first);
    };
  }, [expiresAt]);
  return left;
}

const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

// { code, expired, left, error, refresh(fresh) }. `enabled` false: no code is asked for.
export function useProofCode(challengeId, enabled = true) {
  const [state, setState] = useState({ code: null, expiresAt: null, error: null });
  const left = useCountdown(state.expiresAt);

  const refresh = (fresh) =>
    authFetch(`/api/challenges/${challengeId}/proof-code`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fresh: Boolean(fresh) }),
    })
      .then((res) => res.json().then((data) => ({ ok: res.ok, data })))
      .then(({ ok, data }) => {
        if (!ok) throw new Error(data.error || "Couldn't get your code. Try again.");
        setState({ code: data.code, expiresAt: data.expiresAt, error: null });
      })
      .catch((err) => setState((s) => ({ ...s, error: err.message || "Couldn't get your code. Try again." })));

  useEffect(() => {
    if (enabled) refresh(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the form opens
  }, [enabled, challengeId]);

  return { code: state.code, error: state.error, left, expired: left === 0, refresh };
}

const CODE_HOW = {
  video: "Show it on screen or say it out loud in your video.",
  display: "Keep it visible in the same photo as the display (e.g. on your phone next to it).",
};

// `use`: "video" or "display" (the code is needed), "screenshot" (shown, but not needed).
export function ProofCodeCard({ proofCode, use = "display" }) {
  const { code, error, left, expired, refresh } = proofCode;
  const needed = use !== "screenshot";
  return (
    <div
      className={`rounded-xl border p-3 text-center ${needed ? "border-rival-red/40 bg-rival-red/5" : "border-border-subtle bg-background"}`}
      data-testid="proof-code"
    >
      <p className="text-label uppercase text-muted-2">Your one-time code</p>
      {code ? (
        <>
          <p
            className={`mt-1 font-mono text-4xl font-black tracking-[0.3em] ${
              expired ? "text-muted-3 line-through" : needed ? "text-foreground" : "text-muted"
            }`}
          >
            {code}
          </p>
          <p className="mt-1 text-meta text-muted">
            {expired
              ? "This code has expired."
              : !needed
                ? "Not needed for an app screenshot."
                : `${CODE_HOW[use]} Valid for ${left == null ? `${PROOF_CODE_MINUTES} minutes` : mmss(left)}.`}
          </p>
          {expired ? (
            <button type="button" onClick={() => refresh(true)} className="btn btn-secondary mt-2">
              Get a new code
            </button>
          ) : (
            needed && (
              <button type="button" onClick={() => refresh(true)} className="mt-1 text-meta font-semibold text-muted-2 underline">
                Get a new code
              </button>
            )
          )}
        </>
      ) : error ? (
        <>
          <p className="mt-1 text-xs text-rival-red">{error}</p>
          <button type="button" onClick={() => refresh(false)} className="btn btn-secondary mt-2">
            Try again
          </button>
        </>
      ) : (
        <p className="mt-1 text-xs text-muted-2">Getting your code…</p>
      )}
    </div>
  );
}

export function ProofKindPicker({ value, onChange }) {
  return (
    <div>
      <p className="text-xs font-medium text-muted">What are you uploading?</p>
      <div className="mt-1.5 grid grid-cols-2 gap-2" role="radiogroup" aria-label="Proof type">
        {Object.entries(PROOF_KINDS).map(([kind, { label }]) => (
          <button
            key={kind}
            type="button"
            role="radio"
            aria-checked={value === kind}
            onClick={() => onChange(kind)}
            className={`rounded-xl border px-3 py-2 text-sm font-semibold ${
              value === kind
                ? "border-rival-red bg-rival-red/10 text-foreground"
                : "border-border-subtle bg-background text-muted hover:text-foreground-secondary"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      {value && <p className="mt-1 text-meta text-muted-2">{PROOF_KINDS[value].hint}</p>}
    </div>
  );
}

// Fingerprints of a chosen photo for the duplicate check; never throws (best effort).
export async function photoMedia(file, dataUrl) {
  const [hash, dhash] = await Promise.all([fileHash(file).catch(() => null), imageDHash(dataUrl).catch(() => null)]);
  return { photoFileHash: hash || undefined, photoDHash: dhash || undefined };
}

// Ready to send: a code is needed and missing/expired blocks the form.
export const codeReady = (proofCode, needed) => !needed || (Boolean(proofCode.code) && !proofCode.expired);
