"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/app/lib/AuthContext";
import { missingDocuments } from "@/app/lib/legal/agreements";
import { fetchMyAcceptances } from "@/app/lib/legal/acceptances";

export const ACCEPT_PATH = "/accept-agreements";

// Pages a signed-in user can open without having accepted the current versions: the accept
// screen itself, the documents (readable before accepting), the signed-out auth screens, and
// password reset (a recovery link signs the user in, and they should be able to finish it).
const OPEN_PATHS = [
  ACCEPT_PATH,
  "/terms",
  "/waiver",
  "/guidelines",
  "/welcome",
  "/login",
  "/signup",
  "/verify-email",
  "/reset-password",
];

export function isOpenPath(pathname) {
  return OPEN_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

const AgreementsContext = createContext(null);

// { status, markAccepted }: status is null while checking, else { missing, firstTime } for the
// signed-in user. missing is [] when they've accepted every required document at its current
// version.
export function useAgreementStatus() {
  const ctx = useContext(AgreementsContext);
  if (!ctx) throw new Error("useAgreementStatus must be used within an AgreementGate");
  return ctx;
}

// Blocks the app for a signed-in user until they've accepted every required document at its
// current version (app/lib/legal/agreements.js). Anyone who owes an acceptance is sent to
// /accept-agreements, whatever page they land on after logging in (email, Google, a recovery
// link, or an old session). That covers a version bump, an account made before agreements existed,
// an OAuth signup that skipped the signup form, and a signup whose record didn't save.
//
// Acceptances are read from agreement_acceptances once per user per page load. A user who has a
// row for the current version of every document never sees the screen; it comes back only when
// a version in AGREEMENT_VERSIONS changes.
export default function AgreementGate({ children }) {
  const { user } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  // { userId, missing, firstTime } once checked.
  const [status, setStatus] = useState(null);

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
  const owes = Boolean(current && current.missing.length > 0);
  const open = isOpenPath(pathname);

  useEffect(() => {
    if (!owes || open) return;
    const next = `${pathname}${window.location.search}`;
    router.replace(`${ACCEPT_PATH}?next=${encodeURIComponent(next)}`);
  }, [owes, open, pathname, router]);

  const markAccepted = useCallback(() => {
    setStatus((s) => (s && s.userId === userId ? { ...s, missing: [] } : s));
  }, [userId]);

  // Hold a protected page back while checking (rather than flash it and then leave) and while
  // the redirect to the accept screen is under way.
  const blocked = Boolean(user) && !open && (!current || owes);

  return (
    <AgreementsContext.Provider value={{ status: current, markAccepted }}>
      {blocked ? <div className="min-h-screen flex-1 bg-background" /> : children}
    </AgreementsContext.Provider>
  );
}
