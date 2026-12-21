"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/app/lib/supabase";
import { interestsToSave, readSports } from "@/app/lib/homeSports";

// The signed-in member's sports (app/lib/homeSports.js): read for Home, saved by onboarding and
// Settings.

async function loadSports(userId) {
  const [{ data: authData }, profile] = await Promise.all([
    supabase.auth.getUser(),
    supabase.from("profiles").select("sport_interests").eq("id", userId).maybeSingle(),
  ]);
  const interests = profile.error ? [] : profile.data?.sport_interests || [];
  return { ...readSports({ metadata: authData?.user?.user_metadata, interests }), interests };
}

// { status: "loading" | "ready", main, extras, interests }. Signed out: ready with no sports.
export function useMySports(userId) {
  const [state, setState] = useState({ status: "loading", main: null, extras: [], interests: [], for: null });
  useEffect(() => {
    if (!userId) return;
    let live = true;
    loadSports(userId)
      .then((s) => live && setState({ status: "ready", ...s, for: userId }))
      .catch(() => live && setState({ status: "ready", main: null, extras: [], interests: [], for: userId }));
    return () => {
      live = false;
    };
  }, [userId]);
  if (!userId) return { status: "ready", main: null, extras: [], interests: [] };
  return state.for === userId ? state : { status: "loading", main: null, extras: [], interests: [] };
}

export { loadSports };

// Saves to user_metadata (primarySport, extraSports, plus `metadata`) and to
// profiles.sport_interests. The profile save is best effort (see the TODO in SettingsScreen.js).
// Returns { error, warning }.
export async function saveMySports(userId, { main, extras, previousInterests = [], metadata = {} }) {
  const { error: metaError } = await supabase.auth.updateUser({ data: { ...metadata, primarySport: main || "", extraSports: extras } });
  const { error: profileError } = await supabase
    .from("profiles")
    .update({ sport_interests: interestsToSave(main, extras, previousInterests) })
    .eq("id", userId);
  if (profileError) console.error("Failed to save sport_interests:", profileError);
  return { error: metaError?.message || null, warning: profileError ? "Some changes couldn't be saved right now, but your other changes were." : null };
}
