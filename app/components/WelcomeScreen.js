"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/app/lib/AuthContext";
import { KAIROS_COPY } from "@/app/lib/kairosCopy";
import { safeNext } from "@/app/components/legal/AgreementGate";
import SplashScreen from "@/app/components/SplashScreen";

// Where a signed-out visitor lands: every page but the auth and legal ones sends them here
// (proxy.js), with ?next= the page they tried to open. Logging in goes back to it. A signed-in
// member who ends up here (back from Google, or an expired session cookie the browser just
// renewed) goes straight on.
export default function WelcomeScreen() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, initializing } = useAuth();
  const rawNext = searchParams.get("next");
  const next = safeNext(rawNext);
  const withNext = (path) => (next !== "/" ? `${path}?next=${encodeURIComponent(next)}` : path);
  const providerError = searchParams.get("error_description");

  useEffect(() => {
    if (initializing || !user) return;
    // Back from Google or Apple: the page they were opening when they chose it (LoginScreen).
    let target = next;
    try {
      const saved = window.sessionStorage.getItem("kairos_oauth_next_v1");
      window.sessionStorage.removeItem("kairos_oauth_next_v1");
      if (target === "/" && saved) target = safeNext(saved);
    } catch {
      // Home, then.
    }
    router.replace(target);
  }, [initializing, user, next, router]);

  if (initializing || user) return <SplashScreen />;

  const copy = KAIROS_COPY.intro;
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-6 py-10">
        <div className="text-center">
          <h1 className="text-5xl font-extrabold tracking-tight text-foreground">
            KAIROS<span className="text-rival-red">.</span>
          </h1>
          <p className="mt-4 text-base font-semibold text-rival-red">{copy.subtitle}</p>
          <p className="mt-3 text-sm leading-relaxed text-muted">{copy.text}</p>
        </div>

        {rawNext && rawNext !== "/" && (
          <p className="mt-8 rounded-xl border border-border-subtle bg-surface p-3 text-center text-sm text-foreground-secondary" role="status">
            Log in to open that page. Kairos is for members only.
          </p>
        )}
        {providerError && (
          <p className="mt-4 text-center text-sm text-red-500" role="alert">
            {providerError}
          </p>
        )}

        <div className="mt-10 space-y-3">
          <Link
            href={withNext("/login")}
            className="block w-full rounded-full bg-rival-red py-3.5 text-center text-sm font-extrabold tracking-wide text-white transition hover:bg-red-600"
          >
            Log in
          </Link>
          <Link
            href={withNext("/signup/athlete")}
            className="block w-full rounded-full border border-border-subtle bg-surface py-3.5 text-center text-sm font-extrabold tracking-wide text-foreground transition hover:border-rival-red/60 hover:bg-surface-raised"
          >
            Sign up with invite code
          </Link>
        </div>

        <p className="mt-10 text-center text-xs text-muted-2">
          A gym or brand?{" "}
          <Link href="/signup/business" className="font-semibold text-foreground-secondary underline">
            Create a business account
          </Link>
        </p>
        <p className="mt-3 text-center text-xs text-muted-3">
          <Link href="/terms" className="hover:underline">Terms</Link>
          {" · "}
          <Link href="/waiver" className="hover:underline">Waiver</Link>
          {" · "}
          <Link href="/guidelines" className="hover:underline">Guidelines</Link>
        </p>
      </main>
    </div>
  );
}
