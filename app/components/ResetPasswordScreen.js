"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import AuthHeader from "@/app/components/AuthHeader";
import { useAuth } from "@/app/lib/AuthContext";
import { supabase } from "@/app/lib/supabase";
import { PasswordField } from "@/app/components/authFormKit";

// Reads an error Supabase put on the recovery redirect (e.g. an expired link), which arrives as
// #error=...&error_description=... (or in the query string).
function linkErrorFromUrl() {
  const params = new URLSearchParams(window.location.hash.slice(1) || window.location.search);
  const description = params.get("error_description");
  return description ? description.replace(/\+/g, " ") : null;
}

// The emailed reset link (AuthContext.sendPasswordReset) lands here with a recovery session in
// the URL, which supabase-js picks up on load. The user then picks a new password.
export default function ResetPasswordScreen() {
  const router = useRouter();
  const { updatePassword } = useAuth();

  // "checking" | "ready" | "invalid" | "done"
  const [stage, setStage] = useState("checking");
  const [linkError, setLinkError] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const urlError = linkErrorFromUrl();
    // getSession waits for supabase-js to finish reading the recovery tokens from the URL.
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (cancelled) return;
      if (session) {
        setStage("ready");
      } else {
        setLinkError(urlError || "");
        setStage("invalid");
      }
    });
    // Covers a session that shows up after the first check.
    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (!cancelled && session && (event === "PASSWORD_RECOVERY" || event === "SIGNED_IN")) setStage("ready");
    });
    return () => {
      cancelled = true;
      listener?.subscription?.unsubscribe();
    };
  }, []);

  const tooShort = password.length > 0 && password.length < 8;
  const mismatch = confirm.length > 0 && password !== confirm;
  const isValid = password.length >= 8 && password === confirm;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!isValid) return;
    setError("");
    setSubmitting(true);
    try {
      await updatePassword(password);
      setStage("done");
    } catch (err) {
      setError(err.message || "Couldn't update your password. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <AuthHeader />
      <main className="mx-auto w-full max-w-md flex-1 px-6 pb-12">
        <div className="mb-8 text-center">
          <h2 className="text-2xl font-extrabold text-foreground">
            {stage === "done" ? "Password updated" : "Choose a new password"}
          </h2>
        </div>

        {stage === "checking" && <p className="text-center text-sm text-muted-2">Checking your link…</p>}

        {stage === "invalid" && (
          <div className="space-y-6 text-center">
            <p className="text-sm text-muted-2">
              {linkError || "This reset link is invalid or has expired."} Request a new one from the log in screen.
            </p>
            <button
              onClick={() => router.replace("/login")}
              className="w-full rounded-full bg-rival-red py-3 text-sm font-extrabold tracking-wide text-white transition hover:bg-red-600"
            >
              Back to log in
            </button>
          </div>
        )}

        {stage === "ready" && (
          <form onSubmit={handleSubmit} className="space-y-5">
            <PasswordField
              label="New password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              showPassword={showPassword}
              onToggle={() => setShowPassword((v) => !v)}
              placeholder="At least 8 characters"
              autoComplete="new-password"
            />
            <PasswordField
              label="Confirm new password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              showPassword={showPassword}
              onToggle={() => setShowPassword((v) => !v)}
              placeholder="Type it again"
              autoComplete="new-password"
            />

            {tooShort && <p className="text-sm text-muted-2">Use at least 8 characters.</p>}
            {mismatch && <p className="text-sm text-red-500">Passwords don&apos;t match.</p>}
            {error && <p className="text-sm text-red-500">{error}</p>}

            <button
              type="submit"
              disabled={!isValid || submitting}
              className="w-full rounded-full bg-rival-red py-3 text-sm font-extrabold tracking-wide text-white transition hover:bg-red-600 disabled:opacity-40"
            >
              {submitting ? "Saving…" : "Update password"}
            </button>
          </form>
        )}

        {stage === "done" && (
          <div className="space-y-6 text-center">
            <p className="text-sm text-muted-2">You&apos;re signed in with your new password.</p>
            <button
              onClick={() => router.replace("/")}
              className="w-full rounded-full bg-rival-red py-3 text-sm font-extrabold tracking-wide text-white transition hover:bg-red-600"
            >
              Continue
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
