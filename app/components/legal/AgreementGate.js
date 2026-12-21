"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/app/lib/AuthContext";
import { missingDocuments } from "@/app/lib/legal/agreements";
import { fetchMyAcceptances } from "@/app/lib/legal/acceptances";
import { INTRO_PATH, hasSeenIntro } from "@/app/lib/kairosIntro";
import { SPORT_PATH, START_PATH, needsSport, needsStart } from "@/app/lib/onboarding";
import { isPublicPath, welcomeUrlFor } from "@/app/lib/publicPaths";
import { useAccess } from "@/app/lib/AccessContext";
import SplashScreen from "@/app/components/SplashScreen";
import InviteCodeScreen from "@/app/components/access/InviteCodeScreen";

export const ACCEPT_PATH = "/accept-agreements";

// Pages a signed-in user can open whatever onboarding step they're on: the accept screen itself,
// and the pages anyone can open signed out (app/lib/publicPaths.js): the documents (readable
// before accepting), the auth screens, and password reset (a recovery link signs the user in, and
// they should be able to finish it).
export function isOpenPath(pathname) {
  return pathname === ACCEPT_PATH || isPublicPath(pathname);
}

// The onboarding screens after the agreements, in order.
const ONBOARDING_PATHS = [INTRO_PATH, SPORT_PATH, START_PATH];

// Where to go after an onboarding step or logging in: the page the user was sent away from.
// Only same-site paths count ("//evil.com" is another site), and never back to an auth screen or
// an onboarding screen.
export function safeNext(raw) {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) return "/";
  const path = raw.split(/[?#]/)[0];
  return isOpenPath(path) || ONBOARDING_PATHS.includes(path) ? "/" : raw;
}

// How long the splash stays up at least on a fresh load, so its line can be read.
const SPLASH_MIN_MS = 1200;

const AgreementsContext = createContext(null);

// { status, markAccepted }: status is null while checking, else { missing, firstTime } for the
// signed-in user. missing is [] when they've accepted every required document at its current
// version.
export function useAgreementStatus() {
  const ctx = useContext(AgreementsContext);
  if (!ctx) throw new Error("useAgreementStatus must be used within an AgreementGate");
  return ctx;
}

// The door to the app.
//
// Signed out: only the welcome screen, the auth screens and the legal pages
// (app/lib/publicPaths.js). Any other page goes to /welcome?next=<the page>, and logging in comes
// back to it. proxy.js does the same on the server, so this mostly covers a session that ends
// while the app is open.
//
// Signed in, a member goes through each step they still owe before any other page, in order
// (app/lib/onboarding.js):
//   1. invite code: an account that joined without a valid one (Google or Apple with no code)
//      sees "Enter your invite code" and can only enter one or log out
//   2. agreements: anyone who hasn't accepted every required document at its current version
//      (app/lib/legal/agreements.js) goes to /accept-agreements. That covers a version bump, an
//      account made before agreements existed and an OAuth signup.
//   3. the one-time Kairos meaning screen (/meaning; not for business accounts)
//   4. main sport (/select-sports) and 5. start the free month (/start): new members only
// Each step returns to the page they were going to (?next=).
//
// Acceptances are read from agreement_acceptances once per user per page load. It also holds the
// app on the splash screen while the session loads.
export default function AgreementGate({ children }) {
  const { user, initializing } = useAuth();
  const access = useAccess();
  const pathname = usePathname();
  const router = useRouter();
  // { userId, missing, firstTime } once checked.
  const [status, setStatus] = useState(null);
  const [splashDone, setSplashDone] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setSplashDone(true), SPLASH_MIN_MS);
    return () => clearTimeout(timer);
  }, []);

  const userId = user?.id;
  const isBusiness = Boolean(user?.isBusiness);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    fetchMyAcceptances(userId)
      .then((rows) => {
        if (cancelled) return;
        setStatus({ userId, missing: missingDocuments(rows, isBusiness), firstTime: rows.length === 0 });
      })
      .catch((err) => {
        // Don't lock everyone out if the table is unreachable; the next load checks again.
        console.error("Couldn't check agreement acceptances", err);
        if (!cancelled) setStatus({ userId, missing: [], firstTime: false });
      });
    return () => {
      cancelled = true;
    };
  }, [userId, isBusiness]);

  const current = userId && status?.userId === userId ? status : null;
  const open = isOpenPath(pathname);
  const signedOutHere = !initializing && !user && !isPublicPath(pathname);

  // The step this member owes first: "invite", a page to go to, or null. undefined while checking.
  let step = null;
  if (user && !open) {
    if (!access.loaded) step = undefined;
    else if (!access.hasAccess) step = "invite";
    else if (!current) step = undefined;
    else if (current.missing.length > 0) step = ACCEPT_PATH;
    else if (!user.isBusiness && !hasSeenIntro(user)) step = INTRO_PATH;
    else if (needsSport(user)) step = SPORT_PATH;
    else if (needsStart(user)) step = START_PATH;
  }
  const redirectTo = typeof step === "string" && step !== "invite" && step !== pathname ? step : null;

  useEffect(() => {
    if (signedOutHere) {
      router.replace(welcomeUrlFor(`${pathname}${window.location.search}`));
      return;
    }
    if (!redirectTo) return;
    // From an onboarding screen, keep where they were going in the first place.
    const here = ONBOARDING_PATHS.includes(pathname)
      ? new URLSearchParams(window.location.search).get("next") || "/"
      : `${pathname}${window.location.search}`;
    router.replace(`${redirectTo}?next=${encodeURIComponent(here)}`);
  }, [signedOutHere, redirectTo, pathname, router]);

  const markAccepted = useCallback(() => {
    setStatus((s) => (s && s.userId === userId ? { ...s, missing: [] } : s));
  }, [userId]);

  // Hold a protected page back while checking (rather than flash it and then leave) and while a
  // redirect is under way.
  const blocked = signedOutHere || step === undefined || Boolean(redirectTo);

  let content = children;
  if (initializing || !splashDone || blocked) content = <SplashScreen />;
  else if (step === "invite") content = <InviteCodeScreen />;

  return <AgreementsContext.Provider value={{ status: current, markAccepted }}>{content}</AgreementsContext.Provider>;
}
