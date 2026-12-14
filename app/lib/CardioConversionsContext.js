"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { supabase } from "@/app/lib/supabase";

const CardioConversionsContext = createContext(null);

// Real Supabase-backed data (supabase/migrations/20261222000000_cardio_converter.sql) — unlike most of
// this app's state, this isn't mock/localStorage, since the whole point is one shared ratio
// table every athlete and trainer sees the same version of. Athlete-facing surfaces only ever
// see `exercises` (active rows); the admin editor manages its own fetch of inactive rows too
// (see AdminCardioConverter.js) since that's a trainer-only concern this context doesn't need.
export function CardioConversionsProvider({ children }) {
  const [exercises, setExercises] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  // False until the migration is run (the table doesn't exist): the converter stays hidden.
  const [available, setAvailable] = useState(false);

  // No synchronous setLoading(true) here on purpose — the initial `loading` state already
  // starts true, and setting it again as this function's first statement (before the
  // `await` below) would mean the mount effect below calls setState synchronously within an
  // effect, which eslint-plugin-react-hooks flags. A later manual refresh() call just won't
  // flip `loading` back on, which is fine — nothing here surfaces a mid-session spinner.
  const refresh = useCallback(async () => {
    const { data, error: fetchError } = await supabase
      .from("cardio_conversions")
      .select("*")
      .eq("active", true)
      .order("name", { ascending: true })
      .order("unit", { ascending: true });
    if (fetchError) {
      if (!["PGRST205", "42P01"].includes(fetchError.code)) console.error("Couldn't load cardio conversions", fetchError);
      setError(fetchError.message);
      setAvailable(false);
    } else {
      setExercises(data || []);
      setError(null);
      setAvailable((data || []).length > 0);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    (async () => {
      await refresh();
    })();
  }, [refresh]);

  return (
    <CardioConversionsContext.Provider value={{ exercises, loading, error, available, refresh }}>
      {children}
    </CardioConversionsContext.Provider>
  );
}

export function useCardioConversions() {
  const ctx = useContext(CardioConversionsContext);
  if (!ctx) {
    throw new Error("useCardioConversions must be used within a CardioConversionsProvider");
  }
  return ctx;
}
