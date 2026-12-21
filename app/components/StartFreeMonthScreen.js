"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/app/lib/AuthContext";
import { useAccess } from "@/app/lib/AccessContext";
import { markStarted } from "@/app/lib/onboarding";
import { safeNext } from "@/app/components/legal/AgreementGate";

const formatDate = (iso) =>
  new Date(iso).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });

// The last onboarding step for a new member (app/lib/onboarding.js): their free month, and the
// button that takes them into the app. Shown once; AgreementGate sends them here.
export default function StartFreeMonthScreen() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = safeNext(searchParams.get("next"));
  const { user } = useAuth();
  const { access } = useAccess();
  const [leaving, setLeaving] = useState(false);
  const freeUntil = access?.freeUntil && new Date(access.freeUntil) > new Date(access.serverNow || 0) ? access.freeUntil : null;

  const handleStart = async () => {
    if (!user || leaving) return;
    setLeaving(true);
    await markStarted(user);
    router.replace(next);
  };

  return (
    <div className="flex min-h-screen flex-1 flex-col bg-background">
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-6 py-12 text-center">
        <h1 className="text-4xl font-extrabold tracking-tight text-foreground">
          KAIROS<span className="text-rival-red">.</span>
        </h1>
        <h2 className="mt-8 text-2xl font-extrabold text-foreground">Your first month is free</h2>
        <p className="mt-3 text-base leading-relaxed text-foreground-secondary">
          Full access to challenges, programs, leaderboards and the shop. No card needed.
        </p>
        {freeUntil && (
          <p className="mt-4 text-sm font-semibold text-emerald-400" data-testid="free-until">
            Free until {formatDate(freeUntil)}
          </p>
        )}
        <button
          type="button"
          onClick={handleStart}
          disabled={!user || leaving}
          className="mt-10 w-full rounded-full bg-rival-red py-3.5 text-sm font-extrabold tracking-wide text-white transition hover:bg-red-600 disabled:opacity-40"
        >
          {leaving ? "Starting…" : "Start my free month"}
        </button>
      </main>
    </div>
  );
}
