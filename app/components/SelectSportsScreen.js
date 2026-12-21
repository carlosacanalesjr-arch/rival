"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import AuthHeader from "@/app/components/AuthHeader";
import { supabase } from "@/app/lib/supabase";
import SportPicker from "@/app/components/SportPicker";
import { loadSports, saveMySports } from "@/app/lib/mySports";
import { markDoneOnDevice } from "@/app/lib/onboarding";
import { safeNext } from "@/app/components/legal/AgreementGate";

// Onboarding (step 4, app/lib/onboarding.js) and Home's "Pick your sport" prompt: the member's main sport and any
// extras (app/lib/homeSports.js). Home shows challenges for these.
export default function SelectSportsScreen() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [sports, setSports] = useState({ main: null, extras: [] });
  const [previous, setPrevious] = useState([]);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Start from what's saved (earlier answers).
  useEffect(() => {
    let live = true;
    supabase.auth.getUser().then(({ data }) => {
      if (!data?.user || !live) return;
      loadSports(data.user.id)
        .then((s) => {
          if (!live) return;
          setSports({ main: s.main, extras: s.extras });
          setPrevious(s.interests);
        })
        .catch(() => {});
    });
    return () => {
      live = false;
    };
  }, []);

  const isValid = Boolean(sports.main);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!isValid) return;
    setError("");
    setSubmitting(true);
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      setError("You need to be logged in to continue.");
      setSubmitting(false);
      return;
    }
    const result = await saveMySports(user.id, { main: sports.main, extras: sports.extras, previousInterests: previous });
    setSubmitting(false);
    if (result.error) return setError(result.error);
    markDoneOnDevice("sport", user.id);
    router.replace(safeNext(searchParams.get("next")));
  };

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <AuthHeader />
      <main className="mx-auto w-full max-w-md flex-1 px-6 pb-12">
        <div className="mb-6 text-center">
          <h2 className="text-2xl font-extrabold text-foreground">Select your sports</h2>
          <p className="mt-1 text-sm text-muted-2">Pick your main sport, plus any others. Home shows challenges for them.</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          <SportPicker main={sports.main} extras={sports.extras} onChange={setSports} />

          {error && <p className="text-sm text-red-500">{error}</p>}

          <button
            type="submit"
            disabled={!isValid || submitting}
            className="w-full rounded-full bg-rival-red py-3 text-sm font-extrabold tracking-wide text-white transition hover:bg-red-600 disabled:opacity-40"
          >
            {submitting ? "Saving…" : "Continue"}
          </button>
        </form>
      </main>
    </div>
  );
}
