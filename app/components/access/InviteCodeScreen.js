"use client";

import { useState } from "react";
import AuthHeader from "@/app/components/AuthHeader";
import CodeInput from "@/app/components/access/CodeInput";
import { useAuth } from "@/app/lib/AuthContext";
import { useAccess } from "@/app/lib/AccessContext";
import { codeMessage, describeBenefit, redeemCode } from "@/app/lib/accessCodes";

// Shown by AccessGate to a signed-in account that still needs an invite code (signed up with
// Google or Apple while Kairos is invite-only).
export default function InviteCodeScreen() {
  const { user, logOut } = useAuth();
  const { refresh } = useAccess();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [joined, setJoined] = useState(null);

  const submit = async (e) => {
    e.preventDefault();
    if (!code || busy) return;
    setBusy(true);
    setError(null);
    const r = await redeemCode(code);
    setBusy(false);
    if (r.status !== "ok") return setError("We couldn't check that code. Try again.");
    if (!r.result?.ok) return setError(codeMessage(r.result, { atGate: true }));
    setJoined(r.result);
    setTimeout(refresh, 1200);
  };

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <AuthHeader />
      <main className="mx-auto w-full max-w-md flex-1 px-6 pb-12 pt-6">
        <h2 className="text-center text-2xl font-extrabold text-foreground">Enter your invite code</h2>
        <p className="mt-2 text-center text-sm text-muted">
          Kairos is invite-only for now. Enter the code a member or the Kairos team gave you to finish joining.
        </p>

        {joined ? (
          <p role="status" className="mt-8 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 text-center text-sm font-semibold text-emerald-400">
            You&apos;re in! {describeBenefit(joined)} added to your account.
          </p>
        ) : (
          <form onSubmit={submit} className="mt-8 space-y-3">
            <label htmlFor="invite-code" className="block text-xs font-semibold uppercase tracking-wide text-muted-2">
              Invite code
            </label>
            <CodeInput id="invite-code" value={code} onChange={setCode} invalid={Boolean(error)} />
            {error && (
              <p role="alert" className="text-sm text-rival-red">
                {error}
              </p>
            )}
            <button
              type="submit"
              disabled={!code || busy}
              className="w-full rounded-full bg-rival-red py-3 text-sm font-extrabold tracking-wide text-white hover:bg-red-600 disabled:opacity-40"
            >
              {busy ? "Checking…" : "Join Kairos"}
            </button>
          </form>
        )}

        <p className="mt-8 text-center text-xs text-muted-2">
          Signed in as {user?.email}.{" "}
          <button type="button" onClick={logOut} className="font-semibold text-foreground-secondary underline">
            Log out
          </button>
        </p>
      </main>
    </div>
  );
}
