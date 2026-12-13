"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/app/lib/AuthContext";
import { KAIROS_COPY } from "@/app/lib/kairosCopy";
import { markIntroSeen } from "@/app/lib/kairosIntro";
import { safeNext } from "@/app/components/legal/AgreementGate";

// The one-time "what Kairos means" screen. AgreementGate sends each member here once, after
// signup and the agreements; "Let's work" saves that it was seen and continues to where they
// were going. Wording: KAIROS_COPY.intro (app/lib/kairosCopy.js).
export default function KairosIntroScreen() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = safeNext(searchParams.get("next"));
  const { user, initializing } = useAuth();
  const [leaving, setLeaving] = useState(false);
  const copy = KAIROS_COPY.intro;

  useEffect(() => {
    if (!initializing && !user) router.replace("/login");
  }, [initializing, user, router]);

  const handleContinue = async () => {
    if (!user || leaving) return;
    setLeaving(true);
    // Saved on this device right away, so the gate lets them through even if the account
    // update is slow or fails.
    await markIntroSeen(user);
    router.replace(next);
  };

  return (
    <div className="flex min-h-screen flex-1 flex-col bg-background">
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-6 py-12">
        <h1 className="text-4xl font-extrabold tracking-tight text-foreground">{copy.title}</h1>
        <p className="mt-2 text-base font-semibold text-rival-red">{copy.subtitle}</p>
        <p className="mt-6 text-lg leading-relaxed text-foreground-secondary">{copy.text}</p>
        <button
          type="button"
          onClick={handleContinue}
          disabled={!user || leaving}
          className="mt-10 w-full rounded-full bg-rival-red py-3.5 text-sm font-extrabold tracking-wide text-white transition hover:bg-red-600 disabled:opacity-40"
        >
          {copy.button}
        </button>
      </main>
    </div>
  );
}
