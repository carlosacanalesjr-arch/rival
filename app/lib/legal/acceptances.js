"use client";

import { supabase } from "@/app/lib/supabase";

// Both RPCs are security-definer functions (supabase/migrations/20261207000000_agreement_acceptances.sql):
// the database stamps the time and reads the caller's IP from the request itself, so neither can
// be supplied by the browser. The table has no insert policy; these are the only way in.

// Right after supabase.auth.signUp(). With email confirmation on there's no session yet, so this
// identifies the new account by the id signUp returned; the function only accepts an account
// created in the last 15 minutes that has no acceptances yet.
export async function recordSignupAcceptances(userId, acceptances) {
  const { error } = await supabase.rpc("record_signup_agreements", {
    p_user_id: userId,
    p_acceptances: acceptances,
  });
  if (error) throw error;
}

// Signed-in users: the re-accept screen, and anyone whose signup record didn't get saved.
export async function acceptAgreements(acceptances) {
  const { error } = await supabase.rpc("accept_agreements", { p_acceptances: acceptances });
  if (error) throw error;
}

export async function fetchMyAcceptances(userId) {
  const { data, error } = await supabase
    .from("agreement_acceptances")
    .select("document, version")
    .eq("user_id", userId);
  if (error) throw error;
  return data;
}
