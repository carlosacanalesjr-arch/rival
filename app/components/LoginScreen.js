"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import AuthHeader from "@/app/components/AuthHeader";
import { useAuth } from "@/app/lib/AuthContext";
import { supabase } from "@/app/lib/supabase";
import { inputClass, Field, PasswordField } from "@/app/components/authFormKit";
import { safeNext } from "@/app/components/legal/AgreementGate";

function AppleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M16.365 1.43c0 1.14-.42 2.02-1.26 2.83-.9.87-1.98 1.36-3.02 1.27-.12-1.09.42-2.24 1.24-3.02.87-.83 2.06-1.35 3.04-1.08zM20.6 17.2c-.5 1.15-.74 1.66-1.38 2.68-.9 1.44-2.16 3.23-3.73 3.24-1.4.02-1.76-.9-3.66-.9-1.9 0-2.3.88-3.7.92-1.55.05-2.74-1.55-3.65-2.98-1.98-3.06-3.5-8.66-1.46-12.44 1.02-1.87 2.83-3.05 4.8-3.08 1.5-.02 2.9.98 3.66.98.75 0 2.42-1.21 4.08-1.03.7.03 2.65.28 3.9 2.1-.1.06-2.33 1.32-2.3 3.95.02 3.13 2.85 4.18 2.88 4.19-.02.08-.44 1.48-1.44 2.96z" />
    </svg>
  );
}

export function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden>
      <path fill="#4285F4" d="M23.52 12.27c0-.85-.08-1.67-.22-2.45H12v4.64h6.47c-.28 1.48-1.13 2.73-2.4 3.57v2.96h3.88c2.27-2.09 3.57-5.17 3.57-8.72z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.96-1.07 7.95-2.91l-3.88-2.96c-1.08.72-2.46 1.15-4.07 1.15-3.13 0-5.78-2.11-6.73-4.96H1.27v3.05C3.25 21.3 7.31 24 12 24z" />
      <path fill="#FBBC05" d="M5.27 14.32A7.2 7.2 0 0 1 4.89 12c0-.8.14-1.58.38-2.32V6.63H1.27A11.98 11.98 0 0 0 0 12c0 1.93.46 3.76 1.27 5.37l4-3.05z" />
      <path fill="#EA4335" d="M12 4.75c1.76 0 3.34.6 4.58 1.79l3.44-3.44C17.95 1.19 15.24 0 12 0 7.31 0 3.25 2.7 1.27 6.63l4 3.05C6.22 6.86 8.87 4.75 12 4.75z" />
    </svg>
  );
}

export default function LoginScreen() {
  const router = useRouter();
  const searchParams = useSearchParams();
  // The page they tried to open before being sent to the welcome screen (proxy.js).
  const next = safeNext(searchParams.get("next"));
  const { logIn, logInWithProvider, sendPasswordReset } = useAuth();
  // "login" or "forgot": the forgot-password form reuses the email field.
  const [mode, setMode] = useState("login");
  const [resetSent, setResetSent] = useState(false);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const isValid = email.trim().length > 0 && password.length > 0;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!isValid) return;
    setError("");
    setSubmitting(true);
    try {
      const { user: loggedInUser } = await logIn({ email: email.trim(), password });
      const accountType = loggedInUser?.user_metadata?.accountType || "athlete";
      if (accountType === "athlete") {
        const { data: profile } = await supabase
          .from("profiles")
          .select("sport_interests")
          .eq("id", loggedInUser.id)
          .single();
        const hasInterests = Array.isArray(profile?.sport_interests) && profile.sport_interests.length > 0;
        router.replace(hasInterests ? next : `/select-sports?next=${encodeURIComponent(next)}`);
      } else {
        router.replace(next);
      }
    } catch (err) {
      setError(err.message || "Couldn't log in. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  // The browser leaves for the provider and comes back to this site's origin; AgreementGate then
  // asks an account with no invite code for one, and sends anyone who hasn't accepted the current
  // agreements to /accept-agreements.
  const handleProvider = async (provider) => {
    setError("");
    try {
      await logInWithProvider(provider, next);
    } catch (err) {
      setError(err.message || "Couldn't start sign-in. Please try again.");
    }
  };

  const handleForgot = async (e) => {
    e.preventDefault();
    if (!email.trim()) return;
    setError("");
    setSubmitting(true);
    try {
      await sendPasswordReset(email.trim());
      setResetSent(true);
    } catch (err) {
      setError(err.message || "Couldn't send the reset email. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const switchMode = (nextMode) => {
    setMode(nextMode);
    setError("");
    setResetSent(false);
  };

  if (mode === "forgot") {
    return (
      <div className="flex min-h-screen flex-col bg-background">
        <AuthHeader showBack onBack={() => switchMode("login")} />
        <main className="mx-auto w-full max-w-md flex-1 px-6 pb-12">
          <div className="mb-8 text-center">
            <h2 className="text-2xl font-extrabold text-foreground">Reset your password</h2>
            <p className="mt-1 text-sm text-muted-2">We&apos;ll email you a link to choose a new one.</p>
          </div>

          {resetSent ? (
            <div className="rounded-xl border border-border-subtle bg-surface p-4 text-sm text-foreground-secondary">
              If an account exists for <span className="font-semibold text-foreground">{email.trim()}</span>, a
              reset link is on its way. Open it on this device to set a new password.
            </div>
          ) : (
            <form onSubmit={handleForgot} className="space-y-5">
              <Field label="Email">
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  autoComplete="email"
                  className={inputClass}
                />
              </Field>

              {error && <p className="text-sm text-red-500">{error}</p>}

              <button
                type="submit"
                disabled={!email.trim() || submitting}
                className="w-full rounded-full bg-rival-red py-3 text-sm font-extrabold tracking-wide text-white transition hover:bg-red-600 disabled:opacity-40"
              >
                {submitting ? "Sending…" : "Send reset link"}
              </button>
            </form>
          )}

          <p className="mt-8 text-center text-sm text-muted-2">
            <button onClick={() => switchMode("login")} className="font-semibold text-rival-red hover:text-red-400">
              Back to log in
            </button>
          </p>
        </main>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <AuthHeader showBack />
      <main className="mx-auto w-full max-w-md flex-1 px-6 pb-12">
        <div className="mb-8 text-center">
          <h2 className="text-2xl font-extrabold text-foreground">Welcome back</h2>
          <p className="mt-1 text-sm text-muted-2">Log in to keep the streak going.</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          <Field label="Email">
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              autoComplete="email"
              className={inputClass}
            />
          </Field>

          <PasswordField
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            showPassword={showPassword}
            onToggle={() => setShowPassword((v) => !v)}
            placeholder="Enter your password"
            autoComplete="current-password"
          />

          <div className="-mt-3 text-right">
            <button
              type="button"
              onClick={() => switchMode("forgot")}
              className="text-xs font-semibold text-rival-red hover:text-red-400"
            >
              Forgot password?
            </button>
          </div>

          {error && <p className="text-sm text-red-500">{error}</p>}

          <button
            type="submit"
            disabled={!isValid || submitting}
            className="w-full rounded-full bg-rival-red py-3 text-sm font-extrabold tracking-wide text-white transition hover:bg-red-600 disabled:opacity-40"
          >
            {submitting ? "Logging in…" : "Log In"}
          </button>
        </form>

        <div className="my-6 flex items-center gap-3">
          <div className="h-px flex-1 bg-border-subtle" />
          <span className="text-xs font-semibold uppercase tracking-wide text-muted-3">or continue with</span>
          <div className="h-px flex-1 bg-border-subtle" />
        </div>

        <div className="space-y-3">
          <button
            onClick={() => handleProvider("apple")}
            className="flex w-full items-center justify-center gap-2 rounded-full bg-white py-3 text-sm font-bold text-black transition hover:bg-zinc-200"
          >
            <AppleIcon />
            Sign in with Apple
          </button>
          <button
            onClick={() => handleProvider("google")}
            className="flex w-full items-center justify-center gap-2 rounded-full border border-border-subtle bg-white py-3 text-sm font-bold text-black transition hover:bg-zinc-200"
          >
            <GoogleIcon />
            Sign in with Google
          </button>
        </div>

        <p className="mt-8 text-center text-sm text-muted-2">
          Don&apos;t have an account?{" "}
          <button
            onClick={() => router.push(next !== "/" ? `/signup/athlete?next=${encodeURIComponent(next)}` : "/signup/athlete")}
            className="font-semibold text-rival-red hover:text-red-400"
          >
            Sign up
          </button>
        </p>
      </main>
    </div>
  );
}
