"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/app/lib/AuthContext";
import { DOCUMENT_INFO, AGREEMENT_GROUPS, acceptancesFor } from "@/app/lib/legal/agreements";
import { acceptAgreements } from "@/app/lib/legal/acceptances";
import AgreementCheckboxes, { allChecked } from "@/app/components/legal/AgreementCheckboxes";
import { useAgreementStatus, isOpenPath } from "@/app/components/legal/AgreementGate";
import AuthHeader from "@/app/components/AuthHeader";

// Where to go once accepted: the page AgreementGate sent the user away from. Only same-site paths
// count ("//evil.com" is another site), and never back to an auth screen.
function safeNext(raw) {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) return "/";
  const path = raw.split(/[?#]/)[0];
  return isOpenPath(path) ? "/" : raw;
}

// AgreementGate sends every signed-in user who owes an acceptance here. Accepting records the
// current versions and continues; declining signs them out. There's no way into the app without
// accepting.
export default function AcceptAgreementsScreen() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = safeNext(searchParams.get("next"));
  const { user, initializing, logOut } = useAuth();
  const { status, markAccepted } = useAgreementStatus();

  const [checked, setChecked] = useState({});
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [leaving, setLeaving] = useState(false);

  const owesNothing = status && status.missing.length === 0;

  useEffect(() => {
    if (leaving || initializing) return;
    if (!user) router.replace("/login");
    // Already accepted the current versions (or just did): this screen has nothing to show.
    else if (owesNothing) router.replace(next);
  }, [leaving, initializing, user, owesNothing, next, router]);

  if (!user || !status || owesNothing) return <div className="min-h-screen flex-1 bg-background" />;

  const isBusiness = Boolean(user.isBusiness);
  const { missing, firstTime } = status;
  const groupKeys = AGREEMENT_GROUPS.filter((g) => g.documents.some((d) => missing.includes(d))).map((g) => g.key);
  const ready = allChecked(checked, isBusiness, groupKeys);

  const handleAccept = async () => {
    if (!ready || submitting) return;
    setError("");
    setSubmitting(true);
    try {
      await acceptAgreements(acceptancesFor(groupKeys));
      markAccepted(); // the effect above then continues to `next`
    } catch (err) {
      setError(err.message || "Couldn't save your acceptance. Please try again.");
      setSubmitting(false);
    }
  };

  const handleDecline = async () => {
    setLeaving(true);
    await logOut();
    router.replace("/welcome");
  };

  return (
    <div className="flex min-h-screen flex-1 flex-col bg-background">
      <AuthHeader />
      <main className="mx-auto w-full max-w-md flex-1 px-6 pb-12">
        <div className="mb-6 text-center">
          <h2 className="text-2xl font-extrabold text-foreground">
            {firstTime ? "Before you continue" : "Review our updated agreements"}
          </h2>
          <p className="mt-1 text-sm text-muted-2">
            {firstTime
              ? "Please read and accept these to use Kairos."
              : "Please read and accept them to keep using Kairos."}
          </p>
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
          onClick={handleAccept}
          disabled={!ready || submitting || leaving}
          className="mt-6 w-full rounded-full bg-rival-red py-3 text-sm font-extrabold tracking-wide text-white transition hover:bg-red-600 disabled:opacity-40"
        >
          {submitting ? "Saving…" : "Accept and continue"}
        </button>
        <button
          type="button"
          onClick={handleDecline}
          disabled={submitting || leaving}
          className="mt-3 w-full rounded-full border border-border-subtle py-3 text-sm font-bold text-muted-2 transition hover:text-foreground disabled:opacity-40"
        >
          {leaving ? "Signing out…" : "Decline and sign out"}
        </button>
        <p className="mt-3 text-center text-xs text-muted-3">
          You need to accept these agreements to use Kairos.
        </p>
      </main>
    </div>
  );
}
