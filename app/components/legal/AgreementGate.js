"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { useAuth } from "@/app/lib/AuthContext";
import { DOCUMENT_INFO, AGREEMENT_GROUPS, missingDocuments, acceptancesFor } from "@/app/lib/legal/agreements";
import { fetchMyAcceptances, acceptAgreements } from "@/app/lib/legal/acceptances";
import AgreementCheckboxes, { allChecked } from "@/app/components/legal/AgreementCheckboxes";
import AuthHeader from "@/app/components/AuthHeader";

// Pages a signed-in user can open without having accepted the current versions: the documents
// themselves (readable before accepting) and the signed-out auth screens.
const OPEN_PATHS = ["/terms", "/waiver", "/guidelines", "/welcome", "/login", "/signup", "/verify-email"];

function isOpenPath(pathname) {
  return OPEN_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

// Blocks the app for a signed-in user until they've accepted every required document at its
// current version (app/lib/legal/agreements.js). Covers a version bump, an account made before
// agreements existed, an OAuth signup that skipped the signup form, and a signup whose record
// didn't save. Checked once per user per page load.
export default function AgreementGate({ children }) {
  const { user, logOut } = useAuth();
  const pathname = usePathname();
  // { userId, missing } once checked; missing is [] when nothing is owed.
  const [status, setStatus] = useState(null);

  const userId = user?.id;
  const isBusiness = Boolean(user?.isBusiness);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    fetchMyAcceptances(userId)
      .then((rows) => {
        if (!cancelled) setStatus({ userId, missing: missingDocuments(rows, isBusiness) });
      })
      .catch((err) => {
        // Don't lock everyone out if the table is unreachable; the next load checks again.
        console.error("Couldn't check agreement acceptances", err);
        if (!cancelled) setStatus({ userId, missing: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [userId, isBusiness]);

  if (!user || isOpenPath(pathname)) return children;

  const current = status?.userId === userId ? status : null;
  // Still checking: hold the page back rather than flash it and then cover it.
  if (!current) return <div className="min-h-screen flex-1 bg-background" />;
  if (current.missing.length === 0) return children;

  return (
    <ReacceptScreen
      missing={current.missing}
      isBusiness={isBusiness}
      onAccepted={() => setStatus({ userId, missing: [] })}
      onLogOut={logOut}
    />
  );
}

function ReacceptScreen({ missing, isBusiness, onAccepted, onLogOut }) {
  const [checked, setChecked] = useState({});
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const groupKeys = AGREEMENT_GROUPS.filter((g) => g.documents.some((d) => missing.includes(d))).map((g) => g.key);
  const ready = allChecked(checked, isBusiness, groupKeys);

  const handleContinue = async () => {
    if (!ready) return;
    setError("");
    setSubmitting(true);
    try {
      await acceptAgreements(acceptancesFor(groupKeys));
      onAccepted();
    } catch (err) {
      setError(err.message || "Couldn't save your acceptance. Please try again.");
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-1 flex-col bg-background">
      <AuthHeader />
      <main className="mx-auto w-full max-w-md flex-1 px-6 pb-12">
        <div className="mb-6 text-center">
          <h2 className="text-2xl font-extrabold text-foreground">Review our updated agreements</h2>
          <p className="mt-1 text-sm text-muted-2">Please read and accept them to keep using Kairos.</p>
        </div>

        <ul className="mb-5 space-y-1.5 text-sm text-foreground-secondary">
          {missing.map((doc) => (
            <li key={doc} className="flex gap-2.5">
              <span className="text-rival-red">•</span>
              <a
                href={DOCUMENT_INFO[doc].href}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-foreground underline-offset-2 hover:underline"
              >
                {DOCUMENT_INFO[doc].title}
              </a>
            </li>
          ))}
        </ul>

        <AgreementCheckboxes isBusiness={isBusiness} checked={checked} onChange={setChecked} only={groupKeys} />

        {error && <p className="mt-4 text-sm text-red-500">{error}</p>}

        <button
          type="button"
          onClick={handleContinue}
          disabled={!ready || submitting}
          className="mt-6 w-full rounded-full bg-rival-red py-3 text-sm font-extrabold tracking-wide text-white transition hover:bg-red-600 disabled:opacity-40"
        >
          {submitting ? "Saving…" : "Continue"}
        </button>
        <button
          type="button"
          onClick={onLogOut}
          className="mt-3 w-full py-2 text-sm font-semibold text-muted-2 hover:text-foreground"
        >
          Log out
        </button>
      </main>
    </div>
  );
}
